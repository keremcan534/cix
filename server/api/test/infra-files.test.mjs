// The deploy files (server/api/Dockerfile, server/infra/*, .github/workflows/*) read as text: what must hold for a
// clean rebuild, a safe deploy and a restore. No Docker: the workflow's own steps build and validate. restore.sh's
// id step runs its own SQL on a scratch database (no API, no wallet rows: nothing for the money checks).
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const root = path.join(import.meta.dirname, '..', '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const api = path.join(root, 'server', 'api');
// Short failure messages: the pattern, not the whole file.
const has = (text, re) => assert.ok(re.test(text), `missing: ${re}`);
const hasNot = (text, re) => assert.ok(!re.test(text), `still there: ${re}`);

/** The services of compose.yaml as { name: its text }, split on the two-space service keys. */
function services(yaml) {
  const body = yaml.split(/^services:\n/m)[1].split(/^\S/m)[0];
  const out = {};
  for (const part of body.split(/^(?= {2}[a-z][\w-]*:\s*$)/m)) {
    const m = /^ {2}([a-z][\w-]*):/.exec(part);
    if (m) out[m[1]] = part;
  }
  return out;
}

describe('API image', () => {
  const docker = read('server/api/Dockerfile');
  const copies = [...docker.matchAll(/^COPY\s+(.+)$/gm)].map((m) => m[1].trim().split(/\s+/).slice(0, -1));

  it('copies only what git has, so a clean checkout (new server, restore) builds', () => {
    for (const srcs of copies)
      for (const src of srcs) {
        if (src.includes('*')) {
          const re = new RegExp(`^${src.replace(/\./g, '\\.').replace(/\*/g, '.*')}$`);
          assert.ok(fs.readdirSync(api).some((f) => re.test(f)), `${src}: nothing matches in server/api`);
        } else assert.ok(fs.existsSync(path.join(api, src)), `${src}: not in server/api`);
      }
  });

  it('copies the large folders before the code and version.txt last, so a deploy rebuilds only small layers', () => {
    const at = (src) => copies.findIndex((s) => s.includes(src));
    for (const big of ['fx', 'art', 'vip-set', 'migrations', 'tools']) assert.ok(at(big) >= 0 && at(big) < at('*.mjs'), `${big} before *.mjs`);
    assert.equal(at('version.txt'), copies.length - 1, 'version.txt is the last COPY');
  });
});

describe('compose.yaml', () => {
  const svc = services(read('server/infra/compose.yaml'));

  it('gives the whole .env only to the API; the others get the few values they use', () => {
    assert.deepEqual(Object.keys(svc).sort(), ['api', 'caddy', 'finance', 'livekit', 'postgres']);
    for (const [name, text] of Object.entries(svc)) assert.equal(/env_file:/.test(text), name === 'api', `${name}: env_file`);
    has(svc.postgres, /POSTGRES_PASSWORD: \$\{POSTGRES_PASSWORD\}/);
    has(svc.livekit, /LIVEKIT_KEYS: \$\{LIVEKIT_KEYS\}/);
    has(svc.caddy, /DOMAIN: \$\{DOMAIN/);
  });

  it("keeps the API's small pictures on a volume the image gives to the API's user, so a deploy doesn't empty them", () => {
    const dir = /THUMBS_DIR: (\S+)/.exec(svc.api)?.[1];
    assert.ok(dir, 'THUMBS_DIR');
    assert.ok(svc.api.includes(`'thumbs:${dir}'`), 'thumbs volume');
    has(read('server/infra/compose.yaml'), /^ {2}thumbs:$/m);
    const docker = read('server/api/Dockerfile');
    const own = docker.indexOf(`chown node:node ${dir}`);
    assert.ok(own > 0 && own < docker.indexOf('USER node'), `${dir}: made and given to node before USER node`);
  });

  it('runs a LiveKit of a set version, the load test the same', () => {
    const v = /image: livekit\/livekit-server:v(\d+\.\d+\.\d+)\s*$/m.exec(svc.livekit);
    assert.ok(v, 'livekit image with a version');
    has(read('server/infra/loadtest/build-tools.sh'), new RegExp(`^SERVER=v${v[1].replaceAll('.', '\\.')}\\s*$`, 'm'));
  });
});

describe('Caddyfile', () => {
  const caddy = read('server/infra/Caddyfile');

  it('keeps the one-connection join of the voice server shut: it crashed Android phones (17-19 Dec 2026)', () => {
    // A 404 on both paths is what sends the app's LiveKit client to /rtc with two connections, every version on the
    // phones included. Open it only with a @livekit/react-native-webrtc that has livekit/libwebrtc#291 (docs/DENETIM.md).
    const shut = /@oneconnection path (.+)\r?\n\thandle @oneconnection \{\r?\n([\s\S]*?)\n\t\}/.exec(caddy);
    assert.ok(shut, 'the @oneconnection block');
    assert.deepEqual(shut[1].trim().split(/\s+/), ['/rtc/v1', '/rtc/v1/*']);
    has(shut[2], /^\t\trespond 404\r?$/m);
    has(shut[2], /Access-Control-Allow-Origin \*/);
    hasNot(shut[2], /reverse_proxy/);
    // handle blocks are tried in order: before the one that passes everything else on to LiveKit.
    assert.ok(shut.index < caddy.indexOf('reverse_proxy 127.0.0.1:7880'), 'before the LiveKit proxy');
  });
});

describe('Server workflow', () => {
  const wf = read('.github/workflows/server.yml');
  const test = wf.split(/^ {2}deploy:/m)[0];
  const deploy = wf.split(/^ {2}deploy:/m)[1];

  it('builds the API image and validates the Caddyfile on every change', () => {
    has(test, /docker build [^\n]*server\/api/);
    has(test, /caddy validate/);
  });

  it('fails closed on TEST_MODE: a missing variable never turns test coins or device sign-in back on', () => {
    hasNot(wf, /vars\.TEST_MODE \|\| '1'/);
    has(deploy, /TEST_MODE: \$\{\{ vars\.TEST_MODE \}\}/);
    // The unlimited test-coin cap is written only while test mode is on.
    const cap = deploy.split('\n').find((l) => l.includes("TEST_TOPUP_DAILY=0' | sudo tee"));
    assert.ok(cap && /\[ "\$v" = 1 \]/.test(cap), 'TEST_TOPUP_DAILY=0 only when v=1');
    // Test top-ups are not switched on over real store purchases: the phones' stores and the web store (web-store.mjs).
    has(deploy, /platform IN \('android', 'ios', 'web'\) AND NOT sandbox/);
  });

  it('replaces the API folder instead of unpacking over it, and keeps the previous image to roll back to', () => {
    hasNot(deploy, /api \| \$SSH 'tar -C \/opt\/similar -xzf -'/);
    has(deploy, /\/opt\/similar\/api\.new/);
    has(deploy, /similar-api:prev/);
    has(deploy, /Roll the API back/);
  });

  it('keeps restore.sh current and validates a new Caddyfile before it goes live', () => {
    has(deploy, /compose\.yaml Caddyfile backup\.sh restore\.sh/);
    has(deploy, /caddy validate/);
  });

  it('checks the live site at the DOMAIN of the server, not at a fixed sslip.io name', () => {
    for (const line of deploy.split('\n').filter((l) => /curl|url=/.test(l))) assert.ok(!/sslip.io/.test(line), line.trim());
  });

  it('runs the finance panel tests before the panel is put on the server', () => {
    // The panel job tests exactly the files it packs; the deploy takes that package, and only when the job passed.
    const panel = wf.split(/^ {2}panel:/m)[1].split(/^ {2}deploy:/m)[0];
    const at = (text) => panel.indexOf(text);
    assert.ok(at('npm test') > 0 && at('npx tsc --noEmit') > 0, 'panel npm test and tsc');
    assert.ok(at('npm test') < at('finance-pkg/REVISION') && at('finance-pkg/REVISION') < at('upload-artifact'), 'tests, then the package, then the hand-over');
    hasNot(panel, /DEPLOY_SSH_KEY/);
    has(deploy, /needs: \[test, panel\]/);
    has(deploy, /FINANCE_OK: \$\{\{ needs\.panel\.result == 'success' \}\}/);
    const copy = deploy.indexOf('/opt/similar/finance.new');
    const guard = deploy.lastIndexOf('if [ "$FINANCE_OK" = true ]', copy);
    assert.ok(copy > 0 && guard > 0 && copy - guard < 400, 'the copy is inside the FINANCE_OK guard');
    // No panel code runs in the job that holds the server's key.
    hasNot(deploy, /npm (ci|install|test)/);
  });
});

describe('deploy order (deploy-order.sh)', () => {
  const [OLD, NEW] = ['a'.repeat(40), 'b'.repeat(40)];
  const script = path.join(root, 'server', 'infra', 'deploy-order.sh').replaceAll('\\', '/');
  // The script itself, with GitHub's answer in place of curl.
  const order = (args, answer, code = 0) =>
    execFileSync('bash', ['-c', `curl() { printf '%s' "$ANSWER"; return ${code}; }; export -f curl; bash "$0" "$@"`, script, ...args], {
      env: { ...process.env, GITHUB_REPOSITORY: 'x/y', ANSWER: answer }, encoding: 'utf8',
    }).trim();
  const compare = (ahead, behind) => JSON.stringify({ status: 'x', ahead_by: ahead, behind_by: behind, total_commits: ahead }, null, 2);

  it('a commit the live one already has is older; a newer one, or one of another history, goes out', () => {
    assert.equal(order([OLD, NEW], compare(0, 4)), 'older');
    assert.equal(order([OLD, NEW], JSON.stringify({ ahead_by: 0, behind_by: 12 })), 'older');
    assert.equal(order([NEW, OLD], compare(4, 0)), 'go');
    assert.equal(order([NEW, OLD], compare(10, 0)), 'go');
    assert.equal(order([NEW, OLD], compare(1, 2)), 'go');
  });

  it('never blocks a deploy it cannot judge: same commit again, live version unknown, no answer', () => {
    assert.equal(order([NEW, NEW], compare(0, 4)), 'go');
    assert.equal(order([NEW, ''], compare(0, 4)), 'go');
    assert.equal(order([NEW, OLD], '', 22), 'go');
    assert.equal(order([NEW, OLD], '{"message":"Not Found"}'), 'go');
  });

  it('the deploy asks before it touches the server, and no waiting deploy is cancelled by a later one', () => {
    const deploy = read('.github/workflows/server.yml').split(/^ {2}deploy:/m)[1];
    const at = deploy.indexOf('server/infra/deploy-order.sh "$GITHUB_SHA" "$live"');
    assert.ok(at > 0 && at < deploy.indexOf('- name: Copy the server files'), 'before the copy');
    has(deploy, /group: server-deploy\n\s+cancel-in-progress: false\n(\s+#.*\n)*\s+queue: max/);
    // Every later step waits for the answer (or runs only after a failure of one that did).
    const later = deploy.slice(at).split(/^ {6}- /m).slice(1);
    assert.ok(later.length > 8);
    for (const step of later) assert.ok(/^ {8}if: .*(steps\.key\.outputs\.ready == 'true'|steps\.health\.outcome == 'failure')/m.test(step), step.split('\n')[0]);
  });
});

describe('restore.sh', () => {
  const text = read('server/infra/restore.sh');
  const PG = { host: process.env.PGHOST ?? '127.0.0.1', port: Number(process.env.PGPORT ?? 5432), user: process.env.POSTGRES_USER ?? 'postgres', password: process.env.POSTGRES_PASSWORD ?? '' };

  it('starts the restored ledger and purchase ids after every id the live database gave (the finance panel holds them)', async () => {
    const seqSql = /seq_sql="([\s\S]*?)"\n/.exec(text)?.[1];
    const sets = [...text.matchAll(/-c "(SELECT setval\([^\n]*\))"/g)].map((m) => m[1]);
    assert.ok(seqSql && sets.length === 2, 'restore.sh reads the live ids and sets both sequences');
    const name = `restore_ids_${process.pid}`;
    const admin = new pg.Client({ ...PG, database: 'postgres' });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    const c = new pg.Client({ ...PG, database: name });
    await c.connect();
    try {
      const schema = 'CREATE TABLE ledger (id bigserial PRIMARY KEY, v int); CREATE TABLE purchases (id bigserial PRIMARY KEY, v int)';
      // The live database: ledger ids 1-6 and 7 (rolled back, but given), purchases 1-3.
      await c.query(schema);
      await c.query('INSERT INTO ledger (v) SELECT g FROM generate_series(1, 6) g; INSERT INTO purchases (v) SELECT g FROM generate_series(1, 3) g');
      await c.query('BEGIN; INSERT INTO ledger (v) VALUES (0); ROLLBACK');
      const [lh, ph] = Object.values((await c.query(seqSql)).rows[0])[0].split(' ');
      const setAll = (l, p) => Promise.all(sets.map((s) => c.query(s.replace('${ledger_hi:-0}', l).replace('${purchases_hi:-0}', p))));
      // The older dump: ledger 1-2, purchase 1, sequences where the dump left them.
      await c.query('DROP TABLE ledger, purchases');
      await c.query(schema);
      await c.query('INSERT INTO ledger (v) VALUES (1), (2); INSERT INTO purchases (v) VALUES (1)');
      await setAll(lh, ph);
      assert.equal((await c.query('INSERT INTO ledger (v) VALUES (9) RETURNING id')).rows[0].id, '8');
      assert.equal((await c.query('INSERT INTO purchases (v) VALUES (9) RETURNING id')).rows[0].id, '4');
      // A new server's empty database: nothing read, nothing breaks.
      await c.query('TRUNCATE ledger, purchases');
      await setAll('0', '0');
    } finally {
      await c.end();
      await admin.query(`DROP DATABASE ${name}`);
      await admin.end();
    }
  });
});

describe('Preview APK', () => {
  const wf = read('.github/workflows/preview.yml');
  it('is signed with the private preview key when it is set, never with the public debug key then', () => {
    has(wf, /PREVIEW_KEYSTORE/);
    has(wf, /android\.injected\.signing\.store\.file/);
    has(wf, /CN=Android Debug/);
  });
  it('is the APK real people install (similarclub.online/huawei): no demo shortcuts, its own updates kept', () => {
    const at = wf.indexOf('- name: Build APK');
    assert.ok(at > 0 && wf.indexOf("EXPO_PUBLIC_DEMO: '0'") > at, 'EXPO_PUBLIC_DEMO=0 belongs to the APK step only');
    has(wf.slice(at), /EXPO_PUBLIC_BUILD:/);
  });
});
