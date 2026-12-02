// Dans Pisti's numbers and sums (dance.mjs, docs/DANS_PISTI.md): the Canlı ayarlar entries (live-registry.mjs, the room
// keys' shape), which level a floor's coins make, and how a floor with no gifts falls back. Pure, like the registry, so
// the app's tests can import it.
export const DANCE_GROUP = 'Dans Pisti';
export const DANCE_LEVELS = 5;
/** Every loop clip is this many beats long, drawn at this tempo; the phone plays it faster or slower for the song. */
export const LOOP_BEATS = 16;
export const LOOP_BPM = 120;
/** A song's tempo the loops can follow (0.75× to 1.5× of their own). */
export const BPM_MIN = 90;
export const BPM_MAX = 180;

const level = (n, coins, who) => ({
  group: DANCE_GROUP,
  field: `danceL${n}`,
  label: `${n}. seviye`,
  default: coins,
  bounds: { min: 100, max: 10_000_000, step: 100, money: true },
  unit: ' jeton',
  help: `Pistte müzik çalarken odaya gelen hediyeler bu kadar jetona ulaşınca ${n}. seviye açılır (${who}). Bir önceki seviyenin altına yazılırsa o seviyeyle birlikte açılır.`,
  text: (a, b) => `Dans Pisti ${n}. seviye: ${a} → ${b} jeton.`,
});
export const DANCE_AMOUNTS = {
  dance_on: {
    group: DANCE_GROUP,
    field: 'danceOn',
    label: 'Dans Pisti açık',
    default: 0,
    bounds: { min: 0, max: 1, step: 1 },
    unit: '',
    help: 'Açıkken oda sahibi, yöneticiler ve DJ’ler hazır müzikle Dans Pisti açar; hediyeler pistin seviyesini yükseltir. Kapalıyken hiçbir odada pist görünmez (çalan müzik çalmaya devam eder). 1: açık, 0: kapalı.',
    text: (a, b) => `Dans Pisti: ${a === '1' ? 'açık' : 'kapalı'} → ${b === '1' ? 'açık' : 'kapalı'}.`,
  },
  dance_level_2: level(2, 2_000, 'ikinci karakter'),
  dance_level_3: level(3, 10_000, 'üçüncü karakter'),
  dance_level_4: level(4, 40_000, 'dördüncü karakter'),
  dance_level_5: level(5, 100_000, 'bütün karakterler'),
  dance_drop_minutes: {
    group: DANCE_GROUP,
    field: 'danceDropMinutes',
    label: 'Seviye düşme süresi',
    default: 10,
    bounds: { min: 1, max: 240, step: 1 },
    unit: ' dakika',
    help: 'Bu kadar dakika hediye gelmezse pist bir seviye iner.',
    text: (a, b) => `Dans Pisti: ${a} → ${b} dakika hediye gelmezse bir seviye iner.`,
  },
};

/** The coins each level starts at ([0, L2, … L5]), never falling, and the drop time, as the settings have them. */
export function danceRules(s) {
  const at = [0];
  for (let n = 2; n <= DANCE_LEVELS; n++) at.push(Math.max(at[n - 2], s[`danceL${n}`]));
  return { on: s.danceOn === 1, at, dropMs: s.danceDropMinutes * 60_000 };
}

/** The level `coins` make (1 to 5). */
export function danceLevel(at, coins) {
  let found = 1;
  for (let n = 2; n <= at.length; n++) if (coins >= at[n - 1]) found = n;
  return found;
}

/**
 * A floor at `now` (ms): for each drop time with no gift since `last` it fell one level, to the start of the level
 * below (from level 1 to nothing). Answers { coins, last } moved on to `now`.
 */
export function settleDance({ coins, last }, now, { at, dropMs }) {
  while (coins > 0 && now - last >= dropMs) {
    // The start of the level below; one that starts where this does (equal settings) falls with it.
    coins = at.filter((x) => x < at[danceLevel(at, coins) - 1]).pop() ?? 0;
    last += dropMs;
  }
  return { coins, last };
}

/** What the phones show: the level, its start, the next one's start (null at the top) and when it falls (ms; null: never). */
export function danceView({ coins, last }, { at, dropMs }) {
  const now = danceLevel(at, coins);
  return { level: now, coins, from: at[now - 1], next: now < at.length ? at[now] : null, dropsAt: coins > 0 ? last + dropMs : null };
}
