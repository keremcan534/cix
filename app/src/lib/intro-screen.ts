// Açılış ekranı (owners, 30 Nov 2026; server/api/intro-screens.mjs, docs/ACILIS_EKRANI.md): the pure rules of the
// full-screen event poster the app shows once it has opened: reading the server's answer defensively, the poster's
// date line and big countdown, how many times a day a phone shows it, and when it may still be shown at all. No
// React Native here, so the node tests read the same.

/** Where the panel's preview dragged the countdown's centre: thousandths of the screen's height, x from its middle. */
export type CountSpot = { x: number; y: number };
export type CountSize = 'big' | 'small';

/** One poster as the phone draws it (server/api/intro-screens.mjs phoneView). */
export type IntroScreen = {
  id: string;
  /** Changes with every save on the server: a changed poster counts afresh. */
  rev: string;
  title: string;
  eventFrom: string | null;
  eventTo: string | null;
  countdownTo: string | null;
  countdownLabel: string;
  /** Where the countdown stands (null: where it always stood) and how big it is (the panel's choice, 31 Dec 2026). */
  countdownSpot: CountSpot | null;
  countdownSize: CountSize;
  link: string | null;
  imageUrl: string | null;
  art: string | null;
  showText: boolean;
  /** How long it stays; the "N Atla" button counts down from it and it closes at 0. */
  seconds: number;
  /** From which second Atla works (0: at once). */
  skipAfter: number;
  /** At most this many times a day on this phone; 0: every time the app opens. */
  perDay: number;
  endsAt: string | null;
};

/** The app's own posters (server READY_ART; app/assets/acilis). */
export const INTRO_ARTS = ['cok-yakinda', 'sahne'] as const;
export type IntroArt = (typeof INTRO_ARTS)[number];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const time = (v: unknown) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null);
const whole = (v: unknown, min: number, max: number, fallback: number) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : fallback);

function spotOf(v: unknown): CountSpot | null {
  const s = v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  if (typeof s?.x !== 'number' || typeof s.y !== 'number' || !(Math.abs(s.x) <= 500) || !(s.y >= 0 && s.y <= 1000)) return null;
  return { x: s.x, y: s.y };
}

type Size = { width: number; height: number };
/** Letters placed by hand shrink with a screen shorter than the one they were placed on, never grow. */
export const spotScale = (screenHeight: number) => Math.min(1, screenHeight / 844);
/**
 * The countdown's top left corner for its spot, kept whole on the screen. x is in the height's thousandths too: the
 * picture fills the height and loses its sides, so the spot stays on the same point of the picture on every phone.
 */
export function spotCorner(spot: CountSpot, screen: Size, box: Size, edge: { top: number; bottom: number }): { left: number; top: number } {
  const within = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
  return {
    left: within(screen.width / 2 + (spot.x * screen.height) / 1000 - box.width / 2, 8, Math.max(8, screen.width - box.width - 8)),
    top: within((spot.y * screen.height) / 1000 - box.height / 2, edge.top + 8, Math.max(edge.top + 8, screen.height - edge.bottom - box.height - 8)),
  };
}

/** The server's answer read defensively: anything malformed is no poster at all, never half of one. */
export function introOf(v: unknown): IntroScreen | null {
  if (!v || typeof v !== 'object') return null;
  const x = v as Record<string, unknown>;
  const id = str(x.id, 24);
  const title = str(x.title, 80);
  const imageUrl = typeof x.imageUrl === 'string' && /^https?:\/\//.test(x.imageUrl) ? x.imageUrl : null;
  const art = typeof x.art === 'string' && (INTRO_ARTS as readonly string[]).includes(x.art) ? x.art : null;
  if (!/^\d{1,18}$/.test(id) || !title || (!imageUrl && !art)) return null;
  const seconds = whole(x.seconds, 3, 15, 5);
  return {
    id,
    rev: str(x.rev, 24),
    title,
    eventFrom: typeof x.eventFrom === 'string' && DAY.test(x.eventFrom) ? x.eventFrom : null,
    eventTo: typeof x.eventTo === 'string' && DAY.test(x.eventTo) ? x.eventTo : null,
    // An app up to 1.2.12 gets countdownTo only for the big one in the middle; countdownAt is the time itself.
    countdownTo: time(x.countdownAt === undefined ? x.countdownTo : x.countdownAt),
    countdownLabel: str(x.countdownLabel, 40),
    countdownSpot: spotOf(x.countdownSpot),
    countdownSize: x.countdownSize === 'small' ? 'small' : 'big',
    link: typeof x.link === 'string' && x.link.startsWith('/') && !x.link.startsWith('//') ? x.link : null,
    imageUrl,
    art,
    showText: x.showText !== false,
    seconds,
    skipAfter: Math.min(whole(x.skipAfter, 0, 15, 0), seconds),
    perDay: whole(x.perDay, 0, 10, 0),
    endsAt: time(x.endsAt),
  };
}

/** "1.12.2026" from "2026-12-01". */
export const dayDots = (d: string) => `${Number(d.slice(8, 10))}.${Number(d.slice(5, 7))}.${d.slice(0, 4)}`;
/** The poster's date line: "1.12.2026 – 26.12.2026", one day alone, or empty. */
export function daysText(s: Pick<IntroScreen, 'eventFrom' | 'eventTo'>): string {
  if (s.eventFrom && s.eventTo) return s.eventFrom === s.eventTo ? dayDots(s.eventFrom) : `${dayDots(s.eventFrom)} – ${dayDots(s.eventTo)}`;
  const one = s.eventFrom ?? s.eventTo;
  return one ? dayDots(one) : '';
}

/** The big countdown: [3, 'Gün'], [5, 'Saat'], [12, 'Dakika']; null once its time has passed (or there is none). */
export function countdownText(to: string | null, now = Date.now()): [number, string] | null {
  const left = to ? Date.parse(to) - now : NaN;
  if (!(left > 0)) return null;
  if (left >= 86_400_000) return [Math.floor(left / 86_400_000), 'Gün'];
  if (left >= 3_600_000) return [Math.floor(left / 3_600_000), 'Saat'];
  return [Math.max(1, Math.ceil(left / 60_000)), 'Dakika'];
}

/** Türkiye's day (UTC+3, no summer time) of a moment: the server counts its days the same way. */
export const trDay = (now = Date.now()) => new Date(now + 3 * 3_600_000).toISOString().slice(0, 10);

/** What this phone remembers of the posters it showed: on which day, which poster (id and rev), how many times. */
export type IntroShown = { day: string; key: string; count: number };
export const shownKey = (s: Pick<IntroScreen, 'id' | 'rev'>) => `${s.id}:${s.rev}`;

/** Whether the poster may be shown now: not past its end, and not already shown its times today on this phone. */
export function mayShow(s: IntroScreen, shown: IntroShown | null, now = Date.now()): boolean {
  if (s.endsAt && Date.parse(s.endsAt) <= now) return false;
  if (s.perDay === 0) return true;
  if (!shown || shown.day !== trDay(now) || shown.key !== shownKey(s)) return true;
  return shown.count < s.perDay;
}

/** The record after it was shown once more. */
export function afterShown(s: IntroScreen, shown: IntroShown | null, now = Date.now()): IntroShown {
  const day = trDay(now);
  const key = shownKey(s);
  return { day, key, count: shown && shown.day === day && shown.key === key ? shown.count + 1 : 1 };
}

/** A remembered record read back (AsyncStorage), or null. */
export function shownOf(v: unknown): IntroShown | null {
  if (!v || typeof v !== 'object') return null;
  const x = v as Record<string, unknown>;
  return typeof x.day === 'string' && typeof x.key === 'string' && typeof x.count === 'number' ? { day: x.day, key: x.key, count: x.count } : null;
}

/**
 * Which poster to show when the opening ends: the server's fresh answer when it came (null there means none is
 * live: nothing, even if one was kept), else the one kept from the last start, if it is still within its time.
 */
export function pickIntro(fresh: IntroScreen | null | undefined, kept: IntroScreen | null): IntroScreen | null {
  if (fresh !== undefined) return fresh;
  return kept;
}
