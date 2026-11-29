// Load test, İlişki (docs/YUK_TESTI.md, docs/ILISKI_SISTEMI_PLAN.md Faz 6): couples using İlişki Merkezi at once.
// Test servers on this machine only (device sign-in ALLOW_DEV_AUTH=1, test coins ALLOW_TEST_TOPUP=1); every virtual
// user is a real account. Each stage makes `couples` relationships (free proposals, accepted), then every person,
// every `think` ms on average, does one of what the Merkez does: read my relationship (/me: heart, today, tasks,
// week's place, anniversaries), the week's ranking, the memories, today's visit, or a message to the partner (the
// chat İDP). Prints each request kind's p50 / p95 / max and errors per stage; the İDP applier and the ranking minute
// run as they do in production.
//
//   node rel-load.mjs --base http://127.0.0.1:7909 --stages 50,150 --seconds 40 [--think 2000]
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(' ')
    .split(/\s*--/)
    .filter(Boolean)
    .map((a) => {
      const [k, ...v] = a.split(/\s+/);
      return [k, v.join(' ') || true];
    }),
);
const BASE = String(args.base ?? 'http://127.0.0.1:7890').replace(/\/+$/, '');
const STAGES = String(args.stages ?? '50,150').split(',').map(Number);
const SECONDS = Number(args.seconds ?? 40);
const THINK = Number(args.think ?? 2000);
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) {
  console.error('Yalnız bu makinedeki bir test sunucusuna yük verilir.');
  process.exit(2);
}
const rnd = (n = 10) => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, path, body, session) {
  const t = performance.now();
  try {
    const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, ms: performance.now() - t, j };
  } catch {
    return { ok: false, status: 0, ms: performance.now() - t, j: {} };
  }
}
async function person(name) {
  const r = await call('POST', '/api/auth/dev', { deviceKey: rnd(40), name });
  if (!r.ok) throw new Error(`giriş: ${r.status} ${r.j.error ?? ''}`);
  // An adult with an older account (the relationship's rules): the test server's own profile route.
  await call('PATCH', '/api/me', { birthDate: '1996-05-05' }, r.j.session);
  return { id: r.j.user.id, session: r.j.session };
}
async function couple(i) {
  const a = await person(`Yük A${i}`);
  const b = await person(`Yük B${i}`);
  const p = await call('POST', '/api/bonds/request', { to: b.id, kind: 'cift', gift: 'free', ref: rnd(12) }, a.session);
  if (!p.ok) return { a, b, ok: false, why: p.j.error };
  const r = await call('POST', '/api/bonds/respond', { id: p.j.bond.id, accept: true }, b.session);
  await call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(12) }, a.session);
  await call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(12) }, b.session);
  return { a, b, ok: r.ok, why: r.j.error };
}

const KINDS = {
  me: (u) => call('GET', '/api/relationships/me', null, u.session),
  ranking: (u) => call('GET', '/api/relationships/rankings?board=week', null, u.session),
  memories: (u) => call('GET', '/api/relationships/memories', null, u.session),
  visit: (u) => call('POST', '/api/relationships/visit', {}, u.session),
  message: (u, partner) => call('POST', '/api/messages', { to: partner.id, text: `selam ${rnd(5)}`, ref: rnd(12) }, u.session),
};
const pick = () => {
  const x = Math.random();
  return x < 0.35 ? 'me' : x < 0.5 ? 'ranking' : x < 0.6 ? 'memories' : x < 0.7 ? 'visit' : 'message';
};
const pct = (xs, p) => (xs.length ? xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((xs.length * p) / 100))] : 0);

for (const n of STAGES) {
  const made = [];
  for (let i = 0; i < n; i += 10) made.push(...(await Promise.all(Array.from({ length: Math.min(10, n - i) }, (_, k) => couple(i + k)))));
  const ok = made.filter((c) => c.ok);
  const why = [...new Set(made.filter((c) => !c.ok).map((c) => c.why))];
  console.log(`\n== ${n} çift (${ok.length} kuruldu${why.length ? `; kurulamayan: ${why.join(', ')}` : ''}), ${ok.length * 2} kişi, ${SECONDS} sn`);
  const stats = Object.fromEntries(Object.keys(KINDS).map((k) => [k, { ms: [], err: 0 }]));
  const end = Date.now() + SECONDS * 1000;
  const loop = async (u, partner) => {
    await sleep(Math.random() * THINK);
    while (Date.now() < end) {
      const k = pick();
      const r = await KINDS[k](u, partner);
      stats[k].ms.push(r.ms);
      if (!r.ok && r.status !== 429) stats[k].err++;
      await sleep(THINK * (0.5 + Math.random()));
    }
  };
  await Promise.all(ok.flatMap((c) => [loop(c.a, c.b), loop(c.b, c.a)]));
  for (const [k, s] of Object.entries(stats)) console.log(`${k.padEnd(9)} ${String(s.ms.length).padStart(6)} istek  p50 ${pct(s.ms, 50).toFixed(0).padStart(5)} ms  p95 ${pct(s.ms, 95).toFixed(0).padStart(5)} ms  max ${Math.max(0, ...s.ms).toFixed(0).padStart(5)} ms  hata ${s.err}`);
}
