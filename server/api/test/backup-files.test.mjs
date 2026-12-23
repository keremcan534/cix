// The nightly backup's evidence files (server/infra/backup.sh, "Yazılım talepleri" of the finance panel): the real script
// runs in a scratch folder; docker, df, curl, age and rclone are small stand-ins on its PATH, the panel's /data a folder.
// No API and no database here: nothing for the money checks.
import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..', '..', '..');
const made = [];
after(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

const SHIMS = {
  // "docker exec" and "docker compose exec" run the command here, with the panel's /data being $DATA.
  docker: `run() { local a=("\${@//\\/data/$DATA}"); "\${a[@]}"; }
case "$1" in
  compose) case "$*" in
      *pg_dump*) [ -z "\${PG_FAIL:-}" ] || exit 1; echo '-- dump' ;;
      *psql*) [ -z "\${PSQL_FAIL:-}" ] || exit 1; for a in "$@"; do case "$a" in ok=* | why=*) echo "$a" ;; esac; done >> "$LOG/sonuc"; cat >> "$LOG/sql" ;;
      *'exec -T finance'*) shift 4; run "$@" ;;
    esac ;;
  ps) [ -n "\${NO_PANEL:-}" ] || echo cid1 ;;
  exec) shift 2
    case "$1" in
      node) [ -z "\${NODE_FAIL:-}" ] || exit 1; mkdir -p "$DATA/backups"; echo db > "$DATA/backups/nightly.db" ;;
      cat) echo "$2" >> "$LOG/cat"
        if [ -n "\${CAT_FAIL:-}" ] && [[ "$2" == *"$CAT_FAIL"* ]]; then printf yarim; exit 1; fi
        run "$@" ;;
      *) run "$@" ;;
    esac ;;
  cp) cp "\${2/#cid1:\\/data/$DATA}" "$3" ;;
esac`,
  df: `echo 'Filesystem 1024-blocks Used Available Capacity Mounted'; echo "/dev/sda1 50000000 1 \${FREE_KB:-40000000} 1% /"`,
  curl: `echo "\${@: -1}" >> "$LOG/ping"`,
  age: `printf 'AGE:%s:' "$2" > "$4"; cat "$5" >> "$4"`,
  rclone: `echo "$*" >> "$LOG/rclone"
[ -z "\${RCLONE_FAIL:-}" ] || [[ "$*" != *"$RCLONE_FAIL"* ]] || exit 1
to="$OUT/\${3//:/_}"
case "$1" in
  obscure) echo "gizli($(cat))" ;;
  lsf) env | grep ^RCLONE_ | sort > "$LOG/rclone-env"; mkdir -p "$OUT/_ftp_"; ls -p "$OUT/_ftp_" ;;
  copy) mkdir -p "$to"; cp -r "$2/." "$to/" ;;
  copyto) mkdir -p "$(dirname "$to")"; cp "$2" "$to" ;;
esac`,
};

const slash = (p) => p.replaceAll('\\', '/');
const sha = (b) => createHash('sha256').update(b).digest('hex');
let dir, srv, data;

/** A server folder with the script and its .env; the panel's /data starts without the evidence folder. */
function server(env = {}) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yedek-'));
  made.push(dir);
  srv = path.join(dir, 'similar');
  data = path.join(dir, 'data');
  for (const d of ['similar', 'data', 'bin', 'log', 'out', 'tmp']) fs.mkdirSync(path.join(dir, d));
  fs.copyFileSync(path.join(root, 'server/infra/backup.sh'), path.join(srv, 'backup.sh'));
  for (const [name, body] of Object.entries(SHIMS)) fs.writeFileSync(path.join(dir, 'bin', name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  setEnv(env);
}
const setEnv = (env) =>
  fs.writeFileSync(path.join(srv, '.env'), Object.entries({ POSTGRES_USER: 'similar', BACKUP_PING_URL: 'https://ping.test/x', ...env }).map(([k, v]) => `${k}=${v}\n`).join(''));
/** The panel stores the bytes under their sha256 (server/request-files.ts). */
function evidence(bytes, name = sha(bytes)) {
  const p = `${name.slice(0, 2)}/${name}`;
  fs.mkdirSync(path.join(data, 'talep-dosyalari', name.slice(0, 2)), { recursive: true });
  fs.writeFileSync(path.join(data, 'talep-dosyalari', p), bytes);
  return p;
}
function bash(args, env = {}) {
  const r = spawnSync('bash', args, {
    cwd: srv,
    encoding: 'utf8',
    env: { ...process.env, PATH: path.join(dir, 'bin') + path.delimiter + process.env.PATH, DATA: slash(data), LOG: slash(path.join(dir, 'log')), OUT: slash(path.join(dir, 'out')), TMPDIR: slash(path.join(dir, 'tmp')), ...env },
  });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}
const backup = (env) => bash(['backup.sh'], env);
/** The files under a folder, as sorted paths with "/". */
const files = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true }).filter((f) => fs.statSync(path.join(d, f)).isFile()).map(slash).sort() : []);
const kept = () => files(path.join(srv, 'backups/talep-dosyalari'));
const databases = () => files(path.join(srv, 'backups')).filter((f) => /^(similar-.*\.sql|finance-.*\.db)\.gz$/.test(f)).length;
/** The lines a stand-in wrote since the last look. */
function log(name) {
  const f = path.join(dir, 'log', name);
  const lines = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n') : [];
  fs.rmSync(f, { force: true });
  return lines;
}
const PING = 'https://ping.test/x';

describe('backup.sh: the evidence files of Yazılım talepleri', () => {
  beforeEach(() => server());

  it('passes when the panel has no such folder, and when it is empty', () => {
    let r = backup();
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(log('ping'), [PING]);
    fs.mkdirSync(path.join(data, 'talep-dosyalari'));
    r = backup();
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(log('ping'), [PING]);
    assert.deepEqual(kept(), []);
    assert.equal(databases(), 2);
  });

  it('passes without a panel', () => {
    const r = backup({ NO_PANEL: '1' });
    assert.equal(r.code, 0, r.out);
    assert.equal(databases(), 1);
  });

  it('copies each file once: the next night takes only the new one', () => {
    const video = Buffer.from(Array.from({ length: 70000 }, (_, i) => (i * 7) % 256)); // every byte value: nothing on the way may change it
    const a = evidence(video);
    const b = evidence('ekran görüntüsü');
    assert.equal(backup().code, 0);
    assert.deepEqual(kept(), [a, b].sort());
    assert.ok(fs.readFileSync(path.join(srv, 'backups/talep-dosyalari', a)).equals(video));
    assert.equal(log('cat').length, 2);

    const c = evidence('yeni kanıt');
    const r = backup();
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /1 yeni kanıt dosyası/);
    assert.equal(log('cat').length, 1);
    assert.deepEqual(kept(), [a, b, c].sort());

    // Gone from the panel's disk: the copy stays.
    fs.rmSync(path.join(data, 'talep-dosyalari'), { recursive: true });
    assert.equal(backup().code, 0);
    assert.deepEqual(kept(), [a, b, c].sort());
  });

  it('leaves alone what is not a finished file: an upload under way, a name that is not a sha256', () => {
    fs.mkdirSync(path.join(data, 'talep-dosyalari/ab'), { recursive: true });
    fs.writeFileSync(path.join(data, 'talep-dosyalari', 'gelen-0123456789abcdef01234567'), 'yarım');
    fs.writeFileSync(path.join(data, 'talep-dosyalari/ab', 'not.txt'), 'x');
    const r = backup();
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(kept(), []);
  });

  it('stops before the disk is full, with the databases backed up, and says so to the alarm', () => {
    evidence('kanıt');
    const r = backup({ FREE_KB: '3000000' });
    assert.equal(r.code, 1);
    assert.match(r.out, /kanıt dosyaları.*diskte yer/i);
    assert.deepEqual(log('ping'), [`${PING}/fail`]);
    assert.equal(databases(), 2);
    assert.deepEqual(kept(), []);
    // Room again: the next night catches up.
    assert.equal(backup().code, 0);
    assert.deepEqual(log('ping'), [PING]);
    assert.equal(kept().length, 1);
  });

  it('never keeps half a file or changed bytes, takes the others, and tries again the next night', () => {
    const half = evidence('yarım kalan');
    const good = evidence('sağlam');
    const broken = evidence('bozulmuş', sha('başka bir şey'));
    const r = backup({ CAT_FAIL: half });
    assert.equal(r.code, 1);
    assert.match(r.out, /2 dosya/);
    assert.equal(databases(), 2);
    assert.deepEqual(kept(), [good]);
    fs.rmSync(path.join(data, 'talep-dosyalari', broken));
    assert.equal(backup().code, 0);
    assert.deepEqual(kept(), [good, half].sort());
  });

  it('sends each file off the server once, encrypted, after the databases', () => {
    setEnv({ BACKUP_S3_BUCKET: 'yedek', S3_BUCKET: 'foto', S3_ENDPOINT: 'https://s3.test', S3_KEY: 'k', S3_SECRET: 's', BACKUP_AGE_RECIPIENT: 'age1abc' });
    const a = evidence('ilk');
    assert.equal(backup().code, 0);
    const out = path.join(dir, 'out/_s3_yedek');
    assert.equal(fs.readFileSync(path.join(out, 'talep-dosyalari', `${a}.age`), 'utf8'), 'AGE:age1abc:ilk');
    assert.deepEqual(log('rclone').map((l) => l.split(' ')[0]), ['copy', 'copyto']);

    const b = evidence('ikinci');
    assert.equal(backup().code, 0);
    assert.deepEqual(log('rclone').filter((l) => l.startsWith('copyto')).map((l) => l.split(' ')[2]), [`:s3:yedek/talep-dosyalari/${b}.age`]);
    assert.equal(backup().code, 0);
    assert.equal(log('rclone').length, 1, 'only the databases');

    // A new key: the old one may be lost, so every file goes again under the new one.
    setEnv({ BACKUP_S3_BUCKET: 'yedek', S3_ENDPOINT: 'https://s3.test', S3_KEY: 'k', S3_SECRET: 's', BACKUP_AGE_RECIPIENT: 'age1yeni' });
    assert.equal(backup().code, 0);
    assert.equal(fs.readFileSync(path.join(out, 'talep-dosyalari', `${a}.age`), 'utf8'), 'AGE:age1yeni:ilk');
    assert.deepEqual(files(path.join(dir, 'tmp')), []);
  });

  it('a file that could not leave the server is sent the next night; the databases had already left', () => {
    setEnv({ BACKUP_RCLONE_REMOTE: 'r2:yedek' });
    const a = evidence('kanıt');
    const r = backup({ RCLONE_FAIL: 'copyto' });
    assert.equal(r.code, 1);
    assert.deepEqual(log('ping'), [`${PING}/fail`]);
    const out = path.join(dir, 'out/r2_yedek');
    assert.equal(files(out).length, 2);
    assert.equal(backup().code, 0);
    assert.equal(fs.readFileSync(path.join(out, 'talep-dosyalari', a), 'utf8'), 'kanıt');
  });

  describe('to the site hosting (GoDaddy) over encrypted FTP', () => {
    const FTP = { BACKUP_FTP_HOST: 'ftp.test', BACKUP_FTP_USER: 'yedek@site.test', BACKUP_FTP_PASSWORD: "'çok gizli'", BACKUP_AGE_RECIPIENT: 'age1abc' };
    const hosting = () => files(path.join(dir, 'out/_ftp_'));

    it('sends the databases and each evidence file, all encrypted, and keeps no second copy of the files here', () => {
      setEnv(FTP);
      const a = evidence('ilk');
      let r = backup();
      assert.equal(r.code, 0, r.out);
      assert.equal(hosting().length, 3);
      assert.ok(hosting().every((f) => f.endsWith('.age')), hosting().join());
      assert.equal(fs.readFileSync(path.join(dir, 'out/_ftp_/talep-dosyalari', `${a}.age`), 'utf8'), 'AGE:age1abc:ilk');
      assert.equal(databases(), 2, 'the databases stay on the server too');
      assert.deepEqual(kept(), []);
      assert.equal(log('cat').length, 1);
      assert.ok(log('rclone').some((l) => l.startsWith('delete --min-age 30d :ftp: ')));

      // The next nights take only the new file from the panel.
      const b = evidence('ikinci');
      r = backup();
      assert.equal(r.code, 0, r.out);
      assert.deepEqual(log('cat'), [`/data/talep-dosyalari/${b}`]);
      assert.deepEqual(log('rclone').filter((l) => l.startsWith('copyto')).map((l) => l.split(' ')[2]), [`:ftp:/talep-dosyalari/${b}.age`]);
      assert.equal(backup().code, 0);
      assert.deepEqual(log('cat'), []);
      assert.deepEqual(log('ping'), [PING, PING, PING]);
      assert.deepEqual(files(path.join(dir, 'tmp')), []);
    });

    it('asks for an encrypted connection, and the password is on no command line and in no output', () => {
      setEnv(FTP);
      const r = backup();
      const env = log('rclone-env');
      for (const l of ['RCLONE_FTP_EXPLICIT_TLS=true', 'RCLONE_FTP_HOST=ftp.test', 'RCLONE_FTP_USER=yedek@site.test', 'RCLONE_FTP_PASS=gizli(çok gizli)']) assert.ok(env.includes(l), env.join('\n'));
      assert.doesNotMatch(log('rclone').join('\n') + r.out, /gizli/);
    });

    it('never goes there unencrypted, nor into the folder of the site', () => {
      setEnv({ ...FTP, BACKUP_AGE_RECIPIENT: '' });
      let r = backup();
      assert.equal(r.code, 1);
      assert.match(r.out, /şifresiz yedek gitmez/);
      assert.deepEqual(hosting(), []);
      for (const [name, dirToo] of [['index.html'], ['public_html', true]]) {
        server(FTP);
        const f = path.join(dir, 'out/_ftp_', name);
        fs.mkdirSync(dirToo ? f : path.dirname(f), { recursive: true });
        if (!dirToo) fs.writeFileSync(f, 'site');
        r = backup();
        assert.equal(r.code, 1);
        assert.match(r.out, /public_html dışında/);
        assert.ok(!hosting().some((x) => x.endsWith('.age')));
        assert.deepEqual(log('ping'), [`${PING}/fail`]);
        assert.equal(databases(), 2);
      }
    });

    it('when it can not be reached the backup stays here, the alarm says so, and the next night catches up', () => {
      setEnv(FTP);
      const a = evidence('kanıt');
      for (const step of ['lsf', 'copy ', 'copyto']) {
        const r = backup({ RCLONE_FAIL: step });
        assert.equal(r.code, 1, step);
        assert.match(r.out, /HATA: yedek bu sunucuda alındı, ama ftp\.test/);
        assert.deepEqual(log('ping'), [`${PING}/fail`]);
        assert.equal(databases(), 2);
        assert.deepEqual(kept(), [a], 'not sent yet: kept');
      }
      const r = backup();
      assert.equal(r.code, 0, r.out);
      assert.deepEqual(kept(), []);
      assert.ok(hosting().includes(`talep-dosyalari/${a}.age`));
    });

    it('keeps the files here when there is another place too, and needs less free room when there is not', () => {
      setEnv(FTP);
      evidence('kanıt');
      assert.equal(backup({ FREE_KB: '3000000' }).code, 0);
      server({ ...FTP, BACKUP_RCLONE_REMOTE: 'r2:yedek' });
      const a = evidence('kanıt');
      assert.equal(backup().code, 0);
      assert.deepEqual(kept(), [a]);
      assert.ok(hosting().includes(`talep-dosyalari/${a}.age`));
    });
  });

  it('writes every outcome for the panel, with the reason, and a run never fails because of it', () => {
    const outcome = (env) => {
      const { code } = backup(env);
      return [code, ...log('sonuc')];
    };
    assert.deepEqual(outcome(), [0, 'ok=1', 'why=']);
    assert.match(log('sql').join('\n'), /^UPDATE backup_state SET/);
    assert.deepEqual(outcome({ PG_FAIL: '1' }), [1, 'ok=0', 'why=uygulama veritabanının yedeği alınamadı']);
    assert.deepEqual(outcome({ NODE_FAIL: '1' }), [1, 'ok=0', 'why=panel veritabanının yedeği alınamadı']);
    setEnv({ BACKUP_FTP_HOST: 'ftp.test', BACKUP_FTP_USER: 'yedek', BACKUP_FTP_PASSWORD: 'gizli', BACKUP_AGE_RECIPIENT: 'age1abc' });
    assert.deepEqual(outcome({ RCLONE_FAIL: 'lsf' }), [1, 'ok=0', 'why=yedek sunucu dışına gitmedi: bağlanılamadı (sunucu adı, kullanıcı ya da şifre)']);
    setEnv({ BACKUP_RCLONE_REMOTE: 'r2:yedek' });
    assert.deepEqual(outcome({ RCLONE_FAIL: 'copy ' }), [1, 'ok=0', 'why=yedek sunucu dışına gönderilemedi']);
    evidence('kanıt');
    assert.match(outcome({ FREE_KB: '1000' })[2], /^why=taleplere eklenen dosyalar eksik kaldı: diskte yer az/);
    const r = backup({ PSQL_FAIL: '1' });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /sonuç veritabanına yazılamadı/);
  });

  it("counts on the find and tar of the panel's image: Debian's, not the smaller ones of Alpine", () => {
    assert.match(fs.readFileSync(path.join(root, 'server/infra/finance/Dockerfile'), 'utf8'), /^FROM node:\d+(-[a-z]+)?-slim\r?$/m);
  });

  it("the steps in docs/SUNUCU.md put a lost file back and find a damaged copy", () => {
    const a = evidence('kanıt bir');
    const b = evidence('kanıt iki');
    assert.equal(backup().code, 0);
    const doc = fs.readFileSync(path.join(root, 'docs/SUNUCU.md'), 'utf8');
    const block = /Kanıt dosyalarını geri yükleme[\s\S]*?```bash\r?\n([\s\S]*?)```/.exec(doc)?.[1];
    assert.ok(block, 'the restore block');
    const [check, restore] = block.split('\n').filter((l) => /talep-dosyalari/.test(l)).map((l) => l.replaceAll('sudo ', ''));
    fs.rmSync(path.join(data, 'talep-dosyalari'), { recursive: true });
    let r = bash(['-c', check]);
    assert.equal(r.code, 0, r.out);
    r = bash(['-c', restore]);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(files(path.join(data, 'talep-dosyalari')), [a, b].sort());
    assert.equal(fs.readFileSync(path.join(data, 'talep-dosyalari', a), 'utf8'), 'kanıt bir');
    fs.chmodSync(path.join(srv, 'backups/talep-dosyalari', a), 0o600);
    fs.writeFileSync(path.join(srv, 'backups/talep-dosyalari', a), 'bozuk');
    r = bash(['-c', check]);
    assert.notEqual(r.code, 0);
    assert.ok(r.out.includes(a), r.out);
  });
});
