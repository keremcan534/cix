// Runs a random mix of requests many at a time, for the money fuzz tests (money-fuzz.test.mjs on a play-money server,
// money-fuzz-prod.test.mjs on one like production). Every label of the mix must be in `labels`, which says how it may
// answer besides 200: an answer not listed fails the run, and so does a label that never went through. A label marked
// `never` is there for its refusal: it fails if it ever goes through.
import assert from 'node:assert/strict';

/** A seeded random, so a failing run can be replayed with the same MONEY_FUZZ_SEED. */
export function seeded(env = process.env.MONEY_FUZZ_SEED) {
  // Never 0 or the modulus: this generator would stay there.
  const start = (Math.abs(Math.trunc(Number(env ?? Date.now()))) % 100_000) + 1;
  let seed = start;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  // The first numbers of small seeds look alike.
  for (let i = 0; i < 10; i++) random();
  return { start: start - 1, random, pick: (list) => list[Math.floor(random() * list.length)] };
}

/** Says which labels answered wrongly (`answers`: label → status → { n, errors }); [] when all is as listed. */
export function problemsOf(labels, answers) {
  const out = [];
  for (const [label, byStatus] of answers) {
    const rule = labels[label];
    if (!rule) {
      out.push(`${label}: karışımda var, kuralı yazılmamış`);
      continue;
    }
    for (const [st, x] of byStatus) {
      if (st === 200 ? rule.never && x.fresh > 0 : !rule.refuse.includes(st)) out.push(`${label}: beklenmeyen ${st} (${x.n} kez) ${[...x.errors].join(' | ')}`);
    }
  }
  for (const [label, rule] of Object.entries(labels)) {
    const byStatus = answers.get(label);
    if (!byStatus) out.push(`${label}: hiç denenmedi`);
    else if (!rule.never && !(byStatus.get(200)?.fresh > 0)) out.push(`${label}: hiç geçmedi (${[...byStatus].map(([st, x]) => `${st}×${x.n} ${[...x.errors].join(' | ')}`).join('; ')})`);
  }
  return out;
}

/**
 * `mix`: [{ w, labels, build }]: build(person) makes the request when it is its turn: [label, method, path, body,
 * session, headers?], several of them (sent at the same moment), or null (nothing to do now). `ops` requests go out
 * `workers` at a time; then the labels that haven't gone through yet are tried on, still several at a time, so a rare
 * one is no matter of luck. Returns { answers, summary, problems }.
 */
export async function runFuzz({ call, people, mix, labels, ops, random, pick, workers = 8 }) {
  const answers = new Map();
  const note = (label, st, j) => {
    const byStatus = answers.get(label) ?? answers.set(label, new Map()).get(label);
    const x = byStatus.get(st) ?? byStatus.set(st, { n: 0, fresh: 0, errors: new Set() }).get(st);
    x.n++;
    // A replay is the answer of a request that went through before: it proves nothing new.
    if (st === 200 && j?.replay !== true) x.fresh++;
    if (st !== 200 && x.errors.size < 4) x.errors.add(String(j?.error ?? '').slice(0, 120));
  };
  const send = async ([label, method, path, body, session, headers]) => {
    try {
      const [st, j] = await call(method, path, body, session, headers);
      note(label, st, j);
    } catch (e) {
      note(label, 0, { error: e.message });
    }
  };
  const go = async (build) => {
    const made = await build(pick(people));
    if (!made) return;
    const requests = Array.isArray(made[0]) ? made : [made];
    // One in ten goes out twice at the same moment, as a double tap or a retry does.
    if (requests.length === 1 && random() < 0.1) requests.push(requests[0]);
    await Promise.all(requests.map(send));
  };
  const total = mix.reduce((s, m) => s + m.w, 0);
  const choose = () => {
    let r = random() * total;
    for (const m of mix) if ((r -= m.w) <= 0) return m;
    return mix[0];
  };
  const run = async (n, next) => {
    let left = n;
    const worker = async () => {
      while (left-- > 0) {
        const m = next();
        if (!m) return;
        await go(m.build);
      }
    };
    await Promise.all(Array.from({ length: workers }, worker));
  };
  await run(ops, choose);
  const missing = () => mix.filter((m) => m.labels.some((l) => (labels[l]?.never ? !answers.has(l) : !(answers.get(l)?.get(200)?.fresh > 0))));
  // Up to 40 rounds: with 12 a rare one was at times never its turn ("hiç denenmedi", CI, Dec 2026).
  for (let round = 0; round < 40 && missing().length; round++) {
    // The missing ones beside some of everything else: what they wait for may come from another request.
    await run(Math.max(40, missing().length * 8), () => (random() < 0.5 ? (pick(missing()) ?? null) : choose()));
  }
  const summary = [...answers]
    .sort(([a], [b]) => a.localeCompare(b, 'tr'))
    .map(([label, byStatus]) => `${label}: ${[...byStatus].sort(([a], [b]) => a - b).map(([st, x]) => `${st}×${x.n}`).join(' ')}`)
    .join('; ');
  return { answers, summary, problems: problemsOf(labels, answers) };
}

/** Fails with every problem and the whole summary. */
export function assertFuzz({ problems, summary }, seed) {
  assert.deepEqual(problems, [], `tohum ${seed}\n${problems.join('\n')}\n${summary}`);
}
