// Satış tahmini (Jeton Ekonomisi, docs/JETON_EKONOMISI.md): what people are expected to buy in the next 24, 48 and 72
// hours and 7 days, from how they bought before, with a range and how the same method did on past days. Pure.
//
// Time is cut into whole 24-hour windows that end now, so an unfinished day is never set beside a whole one. A "mark" i
// is the moment i days ago; everything said of a person at a mark uses only what had happened by then.
//
// Everyone who has bought (at a mark):
//   typical   days a purchase takes them (the time since their first, the wait still open included), drawn towards
//             everyone's when they have few
//   expected  h ÷ typical purchases, times a factor learned from what people in the same state really bought after
//             earlier marks. State: how long since the last purchase against `typical`; whether the balance would fall to
//             the level they usually buy at within h; whether they moved coins in the last two days. Few examples lean
//             on the wider group.
//   amount    their own usual purchase, drawn towards the middle one of everyone's
// The sum over them is scaled by how much earlier forecasts of theirs fell short of, or passed, what was sold (big buyers
// buy more often than the state says).
// First-time buyers: what they brought in the last 7 marks, on average.
// Range (8 in 10): the spread such purchases have by chance, widened by how far off the earlier tests were.
// Tests: the same steps at each past mark with only the marks before it, against what was really sold, beside the plain
// mean of the 7 days before. A sale given back since is left out by the caller, before and after that day alike.
// With too few days, sales or returning buyers there is no figure, only the reason.

const DAY_MS = 864e5;
/** Hours ahead. */
export const HORIZONS = [24, 48, 72, 168];
/** Least data for a figure: days learned from before the first test, tests, purchases, buyers, second purchases. */
export const NEED = Object.freeze({ train: 14, tests: 7, buys: 30, payers: 10, repeats: 10 });
/** Whole days a horizon needs before it opens. */
export const daysNeeded = (hours) => NEED.train + hours / 24 + NEED.tests - 1;
const MAX_MARKS = 90;
const MAX_TESTS = 30;
/** 8 in 10 of a normal spread, and the width while fewer than 3 tests have a result to go by. */
const Z = 1.2816;
const UNTRIED = 2;
const SHARE = 0.8;
/** Expected purchases a state must have seen to stand on its own against the wider group. */
const LEAN = 4;
/** First-time buyers: the marks averaged. Scaling: the marks looked at, and the forecasts' worth of trust in no change. */
const FIRST_MARKS = 7;
const SCALE_MARKS = 14;
const SCALE_TRUST = 1;
/** Since the last purchase ÷ typical: up to these; the last two bins are people back after a long time. */
const LATE = [0.5, 1, 2, 4];
const REGULAR = 2;
const BINS = LATE.length + 1;
const CELLS = BINS * 4;

const middle = (v) => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
};
const breath = () => new Promise((r) => setImmediate(r));
const cents = (x) => Math.round(x * 100) / 100;

/** What a learner has seen: purchases (y) and expected ones (e) by state. */
const newSums = () => ({ y: new Float64Array(CELLS), e: new Float64Array(CELLS) });
/** The factor of each state, each leaning on its lateness group and that on everyone. */
function factorsOf(s) {
  const total = (a) => a.reduce((x, v) => x + v, 0);
  const all = (total(s.y) + LEAN) / (total(s.e) + LEAN);
  const out = new Float64Array(CELLS);
  for (let b = 0; b < BINS; b++) {
    const at = [0, 1, 2, 3].map((k) => b * 4 + k);
    const [y, e] = [s.y, s.e].map((a) => at.reduce((x, c) => x + a[c], 0));
    const group = (y + LEAN * all) / (e + LEAN);
    for (const c of at) out[c] = (s.y[c] + LEAN * group) / (s.e[c] + LEAN);
  }
  return out;
}
/** How many spreads wide the range is, from the earlier tests' misses: 8 in 10 of them would have been inside. */
function widthOf(misses) {
  if (misses.length < 3) return UNTRIED;
  const s = [...misses].sort((a, b) => a - b);
  return Math.max(Z, s[Math.min(s.length, Math.ceil((s.length + 1) * SHARE)) - 1]);
}

/**
 * One forecast at a mark. people: everyone who has bought, with their state; the rest are the marks whose days had ended
 * by then, newest first: what was learned, what first-time buyers brought, what was sold, and the forecasts made there.
 */
function foresee(people, uneven, learned, firsts, sold, fresh, made) {
  const factor = factorsOf(learned ?? newSums());
  const r = { regular: { coins: 0, tl: 0 }, back: { coins: 0, tl: 0 }, first: { coins: 0, tl: 0 }, raw: { coins: 0, tl: 0 } };
  const v = { coins: 0, tl: 0 };
  for (const p of people) {
    const n = p.e * factor[p.cell];
    for (const key of ['coins', 'tl']) {
      (p.regular ? r.regular : r.back)[key] += n * p[key];
      r.raw[key] += n * p[key];
      v[key] += n * p[key] ** 2 * uneven;
    }
  }
  const seen = firsts.filter(Boolean);
  const avg = (key) => (seen.length ? seen.reduce((s, x) => s + x[key], 0) / seen.length : 0);
  for (const key of ['coins', 'tl']) {
    let [did, said] = [0, 0];
    sold.forEach((x, j) => {
      if (!x || !made[j]) return;
      did += x[key] - fresh[j][key];
      said += made[j].raw[key];
    });
    const trust = SCALE_TRUST * r.raw[key];
    const scale = said + trust > 0 ? (did + trust) / (said + trust) : 1;
    r.regular[key] *= scale;
    r.back[key] *= scale;
    r.first[key] = avg(key);
    r[key] = r.regular[key] + r.back[key] + r.first[key];
    r[`sd_${key}`] = Math.sqrt(v[key] * scale ** 2 + avg(`${key}2`));
  }
  return r;
}

/**
 * now, start: ms, the moment asked and the first whole day's start. buys: [{ user, at, coins, tl, before }], all of them
 * in time order (before: the balance right before, or null). stateAt(user, i) → { balance, burn, live } i days before
 * now: coins held, net consumption a day over the week before, whether coins moved in the last two days.
 * → [{ hours, ok, need?, coins, tl, parts, tests, past }], one for each horizon
 */
export async function forecast({ now, start, buys, stateAt }) {
  const days = Math.max(0, Math.floor((now - start) / DAY_MS));
  const known = buys.filter((b) => b.at >= start && b.at <= now);
  const seen = new Set();
  let repeats = 0;
  for (const b of known) seen.has(b.user) ? (repeats += 1) : seen.add(b.user);
  const lacks = (hours) => {
    const want = [['days', days, daysNeeded(hours)], ['buys', known.length, NEED.buys], ['payers', seen.size, NEED.payers], ['repeats', repeats, NEED.repeats]];
    return want.filter(([, have, need]) => have < need).map(([what, have, need]) => ({ what, have, need }));
  };
  const none = (hours, need) => ({ hours, ok: false, need, coins: null, tl: null, parts: null, tests: null, past: [] });
  if (HORIZONS.every((h) => lacks(h).length)) return HORIZONS.map((h) => none(h, lacks(h)));

  // Window w holds the purchases between w + 1 and w days ago.
  const marks = Math.min(days, MAX_MARKS);
  const win = Array.from({ length: marks }, () => ({ coins: 0, tl: 0, by: new Map() }));
  for (const b of known) {
    const w = Math.floor((now - b.at) / DAY_MS);
    if (w >= marks) continue;
    win[w].coins += b.coins;
    win[w].tl += b.tl;
    const l = win[w].by.get(b.user) ?? { n: 0, coins: 0, tl: 0, coins2: 0, tl2: 0 };
    l.n += 1;
    l.coins += b.coins;
    l.tl += b.tl;
    l.coins2 += b.coins ** 2;
    l.tl2 += b.tl ** 2;
    win[w].by.set(b.user, l);
  }
  const spanOf = HORIZONS.map((h) => h / 24);

  // Oldest mark first, each only with what came before it; per horizon and mark i:
  //   learned  the sums of every mark ≥ i · fresh  what first-time buyers brought in the d days after it
  //   sold     what was sold in them · made  the forecast made there
  const [learned, fresh, sold, made] = [0, 1, 2, 3].map(() => spanOf.map(() => new Array(marks + 1).fill(null)));
  const running = spanOf.map(newSums);
  const persons = new Map();
  const all = { again: 0, coins: [], tl: [], before: [] };
  let next = 0;
  for (let i = marks; i >= 0; i--) {
    const mark = now - i * DAY_MS;
    for (; next < known.length && known[next].at <= mark; next++) {
      const b = known[next];
      const p = persons.get(b.user) ?? { n: 0, first: b.at, last: 0, coins: 0, tl: 0, coins2: 0, before: [] };
      if (p.n) all.again += 1;
      p.n += 1;
      p.last = b.at;
      p.coins += b.coins;
      p.tl += b.tl;
      p.coins2 += b.coins ** 2;
      all.coins.push(b.coins);
      all.tl.push(b.tl);
      if (b.before !== null && b.before !== undefined) {
        p.before.push(b.before);
        all.before.push(b.before);
      }
      persons.set(b.user, p);
    }
    // Time watched ÷ purchases after the first, so the wait still open counts too: the gaps seen so far alone would be
    // short in a young record, only because the long ones haven't ended.
    let watched = 0;
    for (const p of persons.values()) watched += (mark - p.first) / DAY_MS;
    const usualGap = Math.max(all.again ? watched / all.again : watched, 0.05);
    const usual = { coins: middle(all.coins) ?? 0, tl: middle(all.tl) ?? 0, before: middle(all.before) ?? 0 };
    // How much one person's purchases differ from their own mean, over everyone who bought twice.
    let [spread, twice] = [0, 0];
    for (const p of persons.values()) if (p.n > 1 && p.coins > 0) {
      spread += Math.max(0, p.coins2 / p.n / (p.coins / p.n) ** 2 - 1);
      twice += 1;
    }
    const uneven = 1 + (spread + 0.5 * 5) / (twice + 5);
    const list = [];
    for (const [user, p] of persons) {
      const typical = Math.max(((mark - p.first) / DAY_MS + usualGap) / p.n, 0.05);
      const late = (mark - p.last) / DAY_MS / typical;
      const bin = LATE.findIndex((e) => late <= e);
      const s = stateAt(user, i);
      const level = p.before.length ? (middle(p.before) * p.before.length + usual.before) / (p.before.length + 1) : usual.before;
      list.push({ user, typical, bin: bin === -1 ? BINS - 1 : bin, regular: late <= REGULAR, s, level, coins: (p.coins + usual.coins) / (p.n + 1), tl: (p.tl + usual.tl) / (p.n + 1) });
    }
    spanOf.forEach((d, k) => {
      const people = list.map((p) => ({ ...p, e: d / p.typical, cell: p.bin * 4 + (p.s.balance - p.s.burn * d <= p.level ? 2 : 0) + (p.s.live ? 1 : 0) }));
      made[k][i] = foresee(people, uneven, learned[k][i + d], fresh[k].slice(i + d, i + d + FIRST_MARKS), sold[k].slice(i + d, i + d + SCALE_MARKS), fresh[k].slice(i + d, i + d + SCALE_MARKS), made[k].slice(i + d, i + d + SCALE_MARKS));
      if (i >= d) {
        // What was bought in the d days after this mark, by those above and by people who had never bought.
        const a = { coins: 0, tl: 0 };
        const f = { coins: 0, tl: 0, coins2: 0, tl2: 0 };
        const count = new Map();
        for (let w = i - 1; w >= i - d; w--) {
          a.coins += win[w].coins;
          a.tl += win[w].tl;
          for (const [user, x] of win[w].by) {
            if (persons.has(user)) count.set(user, (count.get(user) ?? 0) + x.n);
            else for (const key of ['coins', 'tl', 'coins2', 'tl2']) f[key] += x[key];
          }
        }
        for (const p of people) {
          running[k].y[p.cell] += count.get(p.user) ?? 0;
          running[k].e[p.cell] += p.e;
        }
        sold[k][i] = a;
        fresh[k][i] = f;
      }
      learned[k][i] = { y: running[k].y.slice(), e: running[k].e.slice() };
    });
    await breath();
  }

  const rangeOf = (mid, sd, width, digits) => {
    const to = digits ? cents : Math.round;
    return { mid: to(mid), lo: to(Math.max(0, mid - width * sd)), hi: to(mid + width * sd) };
  };

  return HORIZONS.map((hours, k) => {
    const need = lacks(hours);
    if (need.length) return none(hours, need);
    const d = spanOf[k];
    const tests = [];
    for (let i = Math.min(marks - NEED.train, d + MAX_TESTS - 1); i >= d; i--) {
      const f = made[k][i];
      const real = sold[k][i];
      // Only tests whose result was known by this mark set how wide its range is.
      const before = tests.filter((t) => t.i >= i + d);
      const naive = (key) => { let s = 0; for (let w = i; w < i + 7; w++) s += win[w][key]; return (s / 7) * d; };
      tests.push({
        i,
        at: now - i * DAY_MS,
        sold: real,
        coins: rangeOf(f.coins, f.sd_coins, widthOf(before.map((t) => t.missCoins)), 0),
        tl: rangeOf(f.tl, f.sd_tl, widthOf(before.map((t) => t.missTl)), 2),
        plain: { coins: naive('coins'), tl: naive('tl') },
        missCoins: f.sd_coins ? Math.abs(real.coins - f.coins) / f.sd_coins : 0,
        missTl: f.sd_tl ? Math.abs(real.tl - f.tl) / f.sd_tl : 0,
      });
    }
    const score = (key) => {
      const total = tests.reduce((s, t) => s + t.sold[key], 0);
      if (!(total > 0)) return null;
      const pct = (x) => Math.round((x * 1000) / total) / 10;
      return {
        error: pct(tests.reduce((s, t) => s + Math.abs(t.sold[key] - t[key].mid), 0)),
        plain: pct(tests.reduce((s, t) => s + Math.abs(t.sold[key] - t.plain[key]), 0)),
        bias: pct(tests.reduce((s, t) => s + t[key].mid - t.sold[key], 0)),
        inside: tests.filter((t) => t.sold[key] >= t[key].lo && t.sold[key] <= t[key].hi).length,
      };
    };
    const [coins, tl] = [score('coins'), score('tl')];
    // Nothing sold in the days it could be tried on: nothing says how good it is.
    if (!coins) return none(hours, [{ what: 'tested', have: 0, need: 1 }]);
    const f = made[k][0];
    const part = (x) => ({ coins: Math.round(x.coins), tl: cents(x.tl) });
    return {
      hours,
      ok: true,
      need: [],
      coins: rangeOf(f.coins, f.sd_coins, widthOf(tests.map((t) => t.missCoins)), 0),
      tl: rangeOf(f.tl, f.sd_tl, widthOf(tests.map((t) => t.missTl)), 2),
      parts: { regular: part(f.regular), back: part(f.back), first: part(f.first) },
      tests: { n: tests.length, coins, tl },
      past: tests.map((t) => ({ at: new Date(t.at).toISOString(), coins: { ...t.coins, sold: t.sold.coins }, tl: { ...t.tl, sold: cents(t.sold.tl) } })),
    };
  });
}
