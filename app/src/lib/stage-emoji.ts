// Sahne (data/catalog pack 'sahne'): the big animations only someone on a mic sends (owners, 2 Dec 2026). Each plays
// once, to its end, over the sender's photo (components/room/parts SeatReaction), instead of a reaction's usual time.

/** How long each is, ms: its JSON's frames / frame rate; a dancer (a sheet of poses) 8 s. */
export const STAGE_MS: Readonly<Record<string, number>> = {
  'sahne-dj-panda': 8000,
  'sahne-zip-zip-tavsan': 8000,
  'sahne-disco-kedi': 8000,
  'sahne-civciv-shuffle': 8000,
  'sahne-minik-ejderha': 8000,
  'sahne-dansci-ayicik': 8000,
  'sahne-dj-ahtapot': 8000,
  'sahne-disco-penguen': 8000,
  'sahne-uykucu-koala': 8000,
  'sahne-sarkici-kurbaga': 8000,
  'sahne-amigo-civciv': 8000,
  'sahne-mini-aslan': 8000,
  'sahne-uzay-diskosu': 8000,
  'sahne-parti-baslasin': 8000,
  'sahne-cak-beslik': 3000,
  'sahne-ritim-dueti': 3500,
  'sahne-bir-cay': 2600,
  'sahne-barisalim-mi': 2600,
  'sahne-kahkaha': 2600,
  'sahne-roman-havasi': 8000,
  'sahne-halay': 8000,
  'sahne-ankara-misket': 8000,
  'sahne-zeybek': 8000,
  'sahne-horon': 8000,
  'sahne-kolbasti': 8000,
  'sahne-halay-cek': 8000,
  'sahne-horon-cek': 8000,
  'sahne-surpriz-kutusu': 8000,
};
/** Anything Sahne draws on a mic, a duet's other phases too. */
export const isStageArt = (id: string | null | undefined) => !!id && id.startsWith('sahne-');
/** Drawn over a mic as large as Sahne: the Penguen pack too (owners, 3 Dec 2026). */
export const isBigArt = (id: string | null | undefined) => isStageArt(id) || (!!id && id.startsWith('penguen-'));
/** The pop-in before it and the fade after it. */
const AROUND_MS = 600;
/** A person's next Sahne waits this long, so nobody floods the mics. */
export const STAGE_GAP_MS = 3_000;

/** One whose length isn't known (an older upload). */
const UNKNOWN_MS = 5_000;

export const isStage = (id: string | null | undefined): id is string => !!id && Object.hasOwn(STAGE_MS, id);
/** How long it stays on the mic (`ms`: the length of a file the server gave it). */
export const stageStay = (id: string, ms?: number) => (ms ?? (isStage(id) ? STAGE_MS[id] : UNKNOWN_MS)) + AROUND_MS;

// --- Two-person ones: someone starts, another person on a mic answers -------------------------------------------
/** `ask`: what the starter wants ("… istiyor"). Each phase's art (components/ReactionArt) and length: the answer, the end on the starter's mic and on the answerer's, nobody came. */
export type Duet = { id: string; ask: string; reply: string; replyMs: number; success: string; success2: string; successMs: number; alone: string; aloneMs: number };
const duet = (id: string, ask: string, ms: number, successMs = 1_000): Duet => ({ id, ask, reply: `${id}-cevap`, replyMs: ms, success: `${id}-basari`, success2: `${id}-basari2`, successMs, alone: `${id}-cevapsiz`, aloneMs: Math.max(2_000, ms) });
export const DUETS: readonly Duet[] = [
  duet('sahne-cak-beslik', 'çak beşlik yapmak', 2_600, 3_000),
  duet('sahne-ritim-dueti', 'ritim düeti yapmak', 600, 8_000),
  duet('sahne-bir-cay', 'çay ikram etmek', 2_600, 3_000),
  duet('sahne-barisalim-mi', 'barışmak', 2_600, 3_000),
  duet('sahne-halay-cek', 'halay çekmek', 600, 8_000),
  duet('sahne-horon-cek', 'horon çekmek', 600, 8_000),
  duet('sahne-kahkaha', 'birlikte gülmek', 2_600, 3_000),
];
export const duetOf = (id: string | null | undefined) => DUETS.find((d) => d.id === id);
/** Those told with a sheet of poses, not a file per phase (components/ReactionArt STORIES). */
export const STORY_IDS: ReadonlySet<string> = new Set(['sahne-cak-beslik', 'sahne-ritim-dueti', 'sahne-bir-cay', 'sahne-barisalim-mi', 'sahne-kahkaha', 'sahne-surpriz-kutusu', 'sahne-halay-cek', 'sahne-horon-cek']);
/** How long the others may answer; the starter's animation repeats meanwhile. */
export const DUET_WAIT_MS = 8_000;
/** The answer's news may come this late on another phone. */
export const DUET_LATE_MS = 1_200;

/**
 * Phone to phone (lib/live/room-bus 'duet'): `start` (d: which), `reply` to its `n`, and the starter's `done` saying whose
 * answer counts (`w`: a server user id), so every phone shows the same pair.
 */
export type DuetSignal = { s: 'start'; n: string; d: string } | { s: 'reply'; n: string } | { s: 'done'; n: string; w: string };
export function parseDuet(m: Record<string, unknown>): DuetSignal | null {
  const n = typeof m.n === 'string' && /^[a-z0-9]{4,24}$/.test(m.n) ? m.n : null;
  if (!n) return null;
  if (m.s === 'start') return typeof m.d === 'string' && duetOf(m.d) ? { s: 'start', n, d: m.d } : null;
  if (m.s === 'reply') return { s: 'reply', n };
  if (m.s === 'done') return typeof m.w === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(m.w) ? { s: 'done', n, w: m.w } : null;
  return null;
}
