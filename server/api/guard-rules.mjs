// Koruma's numbers (docs/KORUMA.md), apart from guards.mjs so tests and the app's drift test can read them without
// the server's database and LiveKit modules.

/** The gift that starts a Koruma (catalog.mjs GIFT_ROWS, app/src/data/mock.ts GIFTS). */
export const GUARD_CARD = 'koruma';
// Owners, 8 Dec 2026: as İlişki's İDP, the day's gift coins make points (250 coins = 1 point, rounded: 2 999 → 12); a
// day under 6 points costs 8 at the next midnight; a Koruma at 0 points ends. Koruma has nothing to do with Yankı: the
// profile threshold's limit is one number.
export const GUARD_RULES = Object.freeze({
  coinsPerPoint: 250,
  dayMinPoints: 6,
  dropPoints: 8,
  listMax: 50,
  thresholdMax: 200,
  thresholdEveryDays: 7,
});
