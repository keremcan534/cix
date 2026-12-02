// .github/workflows/panel.yml "sifirla": the panel's super admin gets a new password, and two-step verification
// starts again (the panel requires it: an owner who lost the phone must be able to set it up anew). The workflow's
// own script runs here on a scratch copy of the panel's users table (its columns as in the panel's migrations 001
// and 018), and on one from before 018. No API, no wallet rows.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const yml = fs.readFileSync(path.join(import.meta.dirname, '..', '..', '..', '.github', 'workflows', 'panel.yml'), 'utf8');
/** The reset script as the server's finance container gets it (the heredoc, its YAML indentation taken off). */
const script = (() => {
  const lines = yml.split('\n');
  const from = lines.findIndex((l) => l.includes('cat > "$RUNNER_TEMP/reset.mjs" <<\'JS\''));
  assert.ok(from > 0, 'sifirla script');
  const to = lines.findIndex((l, i) => i > from && l.trim() === 'JS');
  return lines
    .slice(from + 1, to)
    .map((l) => l.replace(/^ {10}/, ''))
    .join('\n');
})();

function panelDb(withSecurity) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'panel-reset-'));
  const db = new DatabaseSync(path.join(dir, 'finance.db'));
  db.exec(`CREATE TABLE roles (id INTEGER PRIMARY KEY, key TEXT NOT NULL);
    CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL, role_id INTEGER NOT NULL, password_hash TEXT NOT NULL,
      failed_logins INTEGER NOT NULL DEFAULT 0, locked_until TEXT, mfa_secret TEXT);
    CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL);
    INSERT INTO roles VALUES (1, 'super_admin'), (2, 'finance_manager');
    INSERT INTO users (id, email, role_id, password_hash, failed_logins, locked_until, mfa_secret) VALUES
      (1, 'sahip@panel.test', 1, 'eski', 5, '2099-01-01', 'KAYIPTELEFON'),
      (2, 'finans@panel.test', 2, 'eski2', 0, NULL, 'FINANSTELEFONU');
    INSERT INTO sessions VALUES ('a', 1), ('b', 2);`);
  if (withSecurity) {
    db.exec(`ALTER TABLE users ADD COLUMN mfa_last_step INTEGER; ALTER TABLE users ADD COLUMN mfa_pending TEXT;
      UPDATE users SET mfa_last_step = 123456, mfa_pending = 'YARIM';`);
  }
  db.close();
  return dir;
}

function reset(dir) {
  const r = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-'], { input: script, env: { ...process.env, FC_DATA_DIR: dir, FC_DB_FILE: 'finance.db' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return { out: r.stdout, db: new DatabaseSync(path.join(dir, 'finance.db'), { readOnly: true }) };
}

describe('Panel girişi: sifirla', () => {
  test('yeni parola, kilit ve oturumlar kalkar; iki adımlı doğrulama baştan kurulur', () => {
    const { out, db } = reset(panelDb(true));
    assert.match(out, /^Süper yönetici {2}sahip@panel\.test {2}\S{16}\n$/);
    const owner = db.prepare('SELECT * FROM users WHERE id = 1').get();
    assert.match(owner.password_hash, /^scrypt\$16384\$/);
    assert.deepEqual(
      [owner.failed_logins, owner.locked_until, owner.mfa_secret, owner.mfa_pending, owner.mfa_last_step],
      [0, null, null, null, null],
    );
    assert.equal(db.prepare('SELECT count(*) AS n FROM sessions WHERE user_id = 1').get().n, 0);
    // Nobody else is touched.
    const other = db.prepare('SELECT * FROM users WHERE id = 2').get();
    assert.deepEqual([other.password_hash, other.mfa_secret, other.mfa_pending, other.mfa_last_step], ['eski2', 'FINANSTELEFONU', 'YARIM', 123456]);
    assert.equal(db.prepare('SELECT count(*) AS n FROM sessions WHERE user_id = 2').get().n, 1);
    assert.match(yml, /iki adımlı doğrulaması da sıfırlandı/, 'çalıştıran kişiye söylenir');
  });

  test('güvenlik sütunlarından önceki panelde de çalışır', () => {
    const { db } = reset(panelDb(false));
    const owner = db.prepare('SELECT * FROM users WHERE id = 1').get();
    assert.deepEqual([owner.mfa_secret, owner.failed_logins], [null, 0]);
    assert.notEqual(owner.password_hash, 'eski');
  });
});
