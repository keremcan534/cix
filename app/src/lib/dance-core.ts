// Dans Pisti (docs/DANS_PISTI.md): the pure part. Reading what the server says about a room's floor without trusting
// its shape, keeping the dancers' loop on the song's beat, how tall the floor may be over the chat, and its words.
// The level and the moment it falls are the server's (server/api/dance.mjs); a phone only shows them.

/**
 * A room's floor (the room metadata's `dance`, and a gift packet's). `coins`: gifts so far; `from` / `next`: where this
 * level starts and the next one does (null at the top); `dropsAt`: when it falls a level with no gift until then (server
 * ms; null: never). `clip` / `scene`: the level's dancers and its scenery, this server's own addresses (null: none yet).
 */
export type Dance = { level: number; coins: number; from: number; next: number | null; dropsAt: number | null; clip: string | null; scene: string | null };
/** A gift moved the floor. `up`: it reached a new level with it. */
export type DanceNews = { dance: Dance; up: boolean };
/** A ready-made song (GET /api/dance). */
export type ReadyTrack = { id: string; title: string; artist: string; seconds: number; bpm: number; beatMs: number };
export type DanceMenu = { on: boolean; tracks: ReadyTrack[]; levels: { level: number; coins: number }[]; dropMinutes: number };

export const DANCE_LEVELS = 5;
/** Every loop is this many beats long, drawn at this tempo: 8 seconds (server/api/dance-rules.mjs). */
export const LOOP_BEATS = 16;
export const LOOP_BPM = 120;
export const LOOP_SECONDS = (LOOP_BEATS * 60) / LOOP_BPM;
/** The tempos a loop can follow. */
export const BPM_MIN = 90;
export const BPM_MAX = 180;

const CLIP = /^\/api\/fx\/d\/seviye-([1-5])\.mp4\?v=[0-9a-f]{6,64}$/;
const SCENE = /^\/api\/fx\/d\/sahne-[1-5]\.(?:webp|jpg)\?v=[0-9a-f]{6,64}$/;
const MAX_COINS = Number.MAX_SAFE_INTEGER;

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const whole = (x: unknown, min: number, max: number) => (typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max ? x : null);
const words = (x: unknown, max: number) => (typeof x === 'string' && x.trim() && x.length <= max ? x : null);
export const isBpm = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= BPM_MIN && x <= BPM_MAX;
/** Where a song's first beat is (ms); an odd value counts as its start. */
export const beatMsOf = (x: unknown) => whole(x, 0, 10_000) ?? 0;

/** The floor as the server wrote it; null: no floor, or nothing readable (the room is then as it was before floors). */
export function parseDance(raw: unknown): Dance | null {
  const o = obj(raw);
  if (!o) return null;
  const level = whole(o.level, 1, DANCE_LEVELS);
  const coins = whole(o.coins, 0, MAX_COINS);
  if (level === null || coins === null) return null;
  const from = whole(o.from, 0, MAX_COINS) ?? 0;
  const next = whole(o.next, 1, MAX_COINS);
  return {
    level,
    coins,
    from,
    next: next !== null && next > from ? next : null,
    dropsAt: whole(o.dropsAt, 1, MAX_COINS),
    clip: typeof o.clip === 'string' && CLIP.test(o.clip) ? o.clip : null,
    scene: typeof o.scene === 'string' && SCENE.test(o.scene) ? o.scene : null,
  };
}

/** A gift packet's `dance`. */
export function parseDanceNews(raw: unknown): DanceNews | null {
  const dance = parseDance(raw);
  return dance && { dance, up: obj(raw)?.up === true };
}

/** GET /api/dance; a malformed song is left out. */
export function parseDanceMenu(raw: unknown): DanceMenu {
  const o = obj(raw) ?? {};
  const tracks: ReadyTrack[] = [];
  for (const x of Array.isArray(o.tracks) ? o.tracks.slice(0, 100) : []) {
    const t = obj(x);
    const id = t && typeof t.id === 'string' && /^\d{1,18}$/.test(t.id) ? t.id : null;
    const title = words(t?.title, 80);
    const seconds = whole(t?.seconds, 5, 1200);
    if (!t || !id || !title || !seconds || !isBpm(t.bpm) || tracks.some((y) => y.id === id)) continue;
    tracks.push({ id, title, artist: words(t.artist, 80) ?? '', seconds, bpm: t.bpm, beatMs: beatMsOf(t.beatMs) });
  }
  const levels: DanceMenu['levels'] = [];
  for (const x of Array.isArray(o.levels) ? o.levels.slice(0, DANCE_LEVELS) : []) {
    const l = obj(x);
    const level = whole(l?.level, 1, DANCE_LEVELS);
    const coins = whole(l?.coins, 0, MAX_COINS);
    if (level !== null && coins !== null && level === levels.length + 1) levels.push({ level, coins });
  }
  return { on: o.on === true && tracks.length > 0, tracks, levels, dropMinutes: whole(o.dropMinutes, 1, 240) ?? 10 };
}

// --- On the beat --------------------------------------------------------------------------------------------------
/** How fast the loop plays for a song (1 at the tempo it was drawn at). */
export const loopSpeed = (bpm: number) => bpm / LOOP_BPM;
/** The beat the song is at `sec` seconds in (its first beat is 0; negative before it). */
export const beatAt = (sec: number, bpm: number, beatMs: number) => ((sec - beatMs / 1000) * bpm) / 60;
/** Where in itself the loop is at that moment (seconds): its 16 beats go round with the song's. */
export function loopPos(sec: number, bpm: number, beatMs: number) {
  const b = beatAt(sec, bpm, beatMs) % LOOP_BEATS;
  return (((b + LOOP_BEATS) % LOOP_BEATS) * 60) / LOOP_BPM;
}
/** How far `at` is from `want` in a song that goes round (seconds; the short way). */
export function roundOff(at: number, want: number, length: number) {
  if (!(length > 0)) return Math.abs(at - want);
  const d = Math.abs(at - want) % length;
  return Math.min(d, length - d);
}

// --- On the screen ------------------------------------------------------------------------------------------------
/** The shrunken floor: its level bar alone. */
export const FLOOR_BAR = 34;
export const FLOOR_MAX = 190;
const FLOOR_MIN = 104;
/** What the floor leaves the chat (its handle, tabs and a whole message; lib/room-split CHAT_LEAST is a little less). */
const CHAT_KEEPS = 130;
/** The floor's height in the chat's place, `area` tall: what the chat can spare; its bar alone when that is little; 0: no room. */
export function floorHeight(area: number, small: boolean) {
  const spare = Math.floor(area) - CHAT_KEEPS;
  if (spare < FLOOR_BAR) return 0;
  return !small && spare >= FLOOR_MIN ? Math.min(FLOOR_MAX, spare) : FLOOR_BAR;
}

/**
 * The level rise to show now (0: none): the newest one counted while the floor is in sight (`n`), unless it was shown
 * already (`shown`). So the lights' burst and the "N. SEVİYE!" words play once each: put up again after a gift's or an
 * entry's video, or with the floor grown back, they show no old rise, and a rise that came while they were away shows once.
 */
export const riseToShow = (n: number, shown: number) => (n > shown ? n : 0);

/** How far the level is toward the next one (0 to 1; 1 at the top). */
export const danceProgress = (d: Dance) => (d.next === null ? 1 : Math.min(1, Math.max(0, (d.coins - d.from) / (d.next - d.from))));
/** 12400 → "12.400" */
export const danceNumber = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, '.');
export const danceGoal = (d: Dance) => (d.next === null ? 'En üst seviye' : `${danceNumber(d.coins)} / ${danceNumber(d.next)} jeton`);
/** The last two minutes before it falls: "1:05" (null: not that near, or it can't fall). */
export function dropSoon(d: Dance, now: number): string | null {
  if (d.dropsAt === null || d.level < 2) return null;
  const s = Math.ceil((d.dropsAt - now) / 1000);
  return s > 0 && s <= 120 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : null;
}

/** Who comes at each level, as the chat says it ("Mert ananası getirdi!"). */
const COMES: Record<number, string[]> = { 2: ['çileği'], 3: ['ananası'], 4: ['küpü'], 5: ['ahtapotu', 'kediyi'] };
/** The level whose dancers a clip shows (0: none): the server hands out the nearest lower level's while one isn't made. */
export const clipLevel = (clip: string | null) => Number((clip && CLIP.exec(clip)?.[1]) || 0);

/** The chat's line when a gift of `name`'s raised the floor from `before` to this level. Only dancers the clip has are named. */
export function danceUpLine(name: string, before: number, d: Dance): string {
  const came: string[] = [];
  for (let n = Math.max(1, before) + 1; n <= Math.min(d.level, clipLevel(d.clip)); n++) came.push(...(COMES[n] ?? []));
  const who = came.length > 1 ? `${came.slice(0, -1).join(', ')} ve ${came[came.length - 1]}` : came[0];
  return who ? `🕺 ${name} ${who} getirdi! Pist ${d.level}. seviyede` : `🕺 ${name} pisti ${d.level}. seviyeye çıkardı!`;
}
