// Every staff route (/api/admin/…) refuses a caller with no session (401) and a plain signed-in account (403), before
// it reads or changes anything. The list is the server's own route table: the route objects index.mjs spreads into
// `routes`, imported in a child process (as index.mjs imports them) and read for their keys, so a route added
// tomorrow is swept too. A route that answers otherwise on purpose is listed in ALLOWED with the reason.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { startApi } from './harness.mjs';

const API_DIR = path.join(import.meta.dirname, '..');

/**
 * The keys of index.mjs's `routes` table: each spread object, imported from the module index.mjs imports it from
 * (in a child process, which exits after printing: the modules start nothing that the test process should keep).
 * A spread defined in index.mjs itself has its keys read from its source block.
 */
function routeTable() {
  const src = fs.readFileSync(path.join(API_DIR, 'index.mjs'), 'utf8');
  const imports = new Map();
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'(\.\/[^']+)'/g)) {
    for (const part of m[1].split(',').map((s) => s.trim()).filter(Boolean)) {
      const [orig, local = orig] = part.split(/\s+as\s+/);
      imports.set(local, { file: m[2], name: orig });
    }
  }
  const table = /\nconst routes = \{([\s\S]*?)\n\};/.exec(src);
  assert.ok(table, 'index.mjs: const routes = { … }');
  const spreads = [...table[1].matchAll(/\.\.\.(\w+)/g)].map((m) => m[1]);
  assert.ok(spreads.length > 50, `rota tabloları: ${spreads.length}`);
  const keys = new Set();
  const own = spreads.filter((s) => !imports.has(s));
  for (const name of own) {
    const block = new RegExp(`\\nconst ${name} = \\{([\\s\\S]*?)\\n\\};`).exec(src);
    assert.ok(block, `index.mjs: ${name} bulunamadı`);
    for (const m of block[1].matchAll(/\n {2}(?:async )?'((?:GET|POST|PATCH|PUT|DELETE) \/api\/[^']*)'/g)) keys.add(m[1]);
  }
  for (const m of table[1].matchAll(/\n {2}(?:async )?'((?:GET|POST|PATCH|PUT|DELETE) \/api\/[^']*)'/g)) keys.add(m[1]);
  const list = spreads.filter((s) => imports.has(s)).map((s) => imports.get(s));
  const script = `
    const list = ${JSON.stringify(list)};
    const keys = [];
    for (const { file, name } of list) {
      const mod = await import(new URL(file, ${JSON.stringify(pathToFileURL(API_DIR + path.sep).href)}).href);
      if (!mod[name] || typeof mod[name] !== 'object') throw new Error(file + ' ' + name + ' yok');
      keys.push(...Object.keys(mod[name]));
    }
    process.stdout.write(JSON.stringify(keys));
    process.exit(0);`;
  // The modules read their settings at import; the harness's test values are enough (no database is opened).
  const env = { ...process.env, LIVEKIT_KEYS: 'testkey: testsecret', ALLOW_TEST_TOPUP: '1', ALLOW_DEV_AUTH: '1' };
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: API_DIR, env, encoding: 'utf8', maxBuffer: 16 << 20 });
  for (const k of JSON.parse(out)) keys.add(k);
  return [...keys].sort();
}

/**
 * Routes under /api/admin that answer a plain account on purpose with something other than 403 (none today). Each:
 * 'METHOD /path': { user: status, why }.
 */
const ALLOWED = {};

const h = startApi({});

/** [status, body] of one request; a body that isn't JSON (a file, a CSV) is kept as text. */
async function hit(method, p, session) {
  const r = await fetch(h.base + p, {
    method,
    headers: { 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session}` } : {}) },
    body: method === 'GET' || method === 'DELETE' ? undefined : '{}',
  });
  const text = await r.text();
  let body = text;
  try {
    body = JSON.parse(text);
  } catch {
    // not JSON
  }
  return [r.status, body];
}

describe('Yönetim rotaları: yetki taraması', () => {
  const routes = routeTable();
  const admin = routes.filter((k) => / \/api\/admin(\/|$)/.test(k));

  test('rota tablosu okunur; her yönetim rotası listede', () => {
    assert.ok(routes.length > 400, `rota sayısı ${routes.length}`);
    assert.ok(admin.length > 200, `yönetim rotası ${admin.length}`);
    // A few known ones, so a broken reading can't pass as an empty sweep.
    for (const k of ['POST /api/admin/withdrawals/decide', 'POST /api/admin/withdrawals/start', 'POST /api/admin/agency/adjust', 'POST /api/admin/economy/grant', 'GET /api/admin/money-check'])
      assert.ok(admin.includes(k), k);
    for (const k of Object.keys(ALLOWED)) assert.ok(admin.includes(k), `ALLOWED'da olmayan rota: ${k}`);
  });

  test('oturumsuz istek 401, sıradan hesap 403 alır; hiçbiri bir şey değiştirmez', async () => {
    const user = await h.signUp('Sıradan Kişi');
    const before = (await h.sql.query("SELECT (SELECT count(*) FROM audit_events) AS audit, (SELECT count(*) FROM ledger) AS ledger, (SELECT role FROM users WHERE id = $1) AS role", [user.user.id])).rows[0];
    const wrong = [];
    for (const key of admin) {
      const [method, p] = key.split(' ');
      const [anon, a] = await hit(method, p, null);
      if (anon !== 401) wrong.push(`${key} oturumsuz: ${anon} ${JSON.stringify(a).slice(0, 120)}`);
      const [plain, b] = await hit(method, p, user.session);
      const want = ALLOWED[key]?.user ?? 403;
      if (plain !== want) wrong.push(`${key} sıradan hesap: ${plain} (beklenen ${want}) ${JSON.stringify(b).slice(0, 120)}`);
    }
    assert.deepEqual(wrong, [], `${wrong.length} rota yetkisiz isteği reddetmedi`);
    const after = (await h.sql.query("SELECT (SELECT count(*) FROM audit_events) AS audit, (SELECT count(*) FROM ledger) AS ledger, (SELECT role FROM users WHERE id = $1) AS role", [user.user.id])).rows[0];
    assert.deepEqual(after, before, 'yetkisiz istekler denetim kaydı, para hareketi ya da rol değişikliği bırakmaz');
  });
});
