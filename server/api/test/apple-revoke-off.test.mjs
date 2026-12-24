// Without the "Sign in with Apple" key (or with a file that is not one) nothing is asked of Apple: sign-in and account
// erasure work as before, and the bad key's text is never logged. A remote APPLE_AUTH_URL is ignored.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const pem = (type, o) => crypto.generateKeyPairSync(type, o).privateKey.export({ type: 'pkcs8', format: 'pem' });
const b64 = (s) => Buffer.from(s).toString('base64');
const EC = b64(pem('ec', { namedCurve: 'P-256' }));
/** Loads the module with these settings; prints whether it is on and what keepAppleToken does without a database. */
function load(env) {
  const code = `
    globalThis.fetch = async (u) => { console.log('ASKED ' + u); throw new Error('x'); };
    const m = await import('./apple-tokens.mjs');
    console.log('on=' + m.appleRevokeOn());
    if (!m.appleRevokeOn()) { await m.keepAppleToken({ sub: 'x', clientId: 'y' }, 'c.1'); console.log('revoked=' + (await m.revokeDue())); }
    process.exit(0);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: root, env: { ...process.env, APPLE_SIGNIN_KEY_B64: '', APPLE_SIGNIN_KEY_ID: '', APPLE_SIGNIN_TEAM_ID: '', APNS_TEAM_ID: '', ...env }, encoding: 'utf8' });
  return r.stdout + r.stderr;
}

describe('Apple izni: anahtar yoksa kapalı', () => {
  test('üç ayardan biri eksikse ya da dosya anahtar değilse kapalı; doğru anahtarla açık', () => {
    const all = { APPLE_SIGNIN_KEY_B64: EC, APPLE_SIGNIN_KEY_ID: 'K', APPLE_SIGNIN_TEAM_ID: 'T' };
    for (const [what, env] of Object.entries({
      'hiçbiri yok': {},
      'Key ID yok': { ...all, APPLE_SIGNIN_KEY_ID: '' },
      'Team ID yok': { ...all, APPLE_SIGNIN_TEAM_ID: '' },
    })) {
      const out = load(env);
      assert.match(out, /on=false[\s\S]*revoked=0/, `${what}: ${out}`);
      assert.doesNotMatch(out, /ASKED|not an Apple/, what);
    }
    for (const bad of [b64('gizli-metin'), b64(pem('rsa', { modulusLength: 2048 }))]) {
      const out = load({ ...all, APPLE_SIGNIN_KEY_B64: bad });
      assert.match(out, /on=false/);
      assert.match(out, /APPLE_SIGNIN_KEY_B64 is not an Apple \.p8 key/);
      assert.equal(out.includes(bad) || out.includes('gizli-metin'), false, 'anahtarın içi yazılmaz');
    }
    assert.match(load(all), /on=true/);
    assert.match(load({ ...all, APPLE_SIGNIN_TEAM_ID: '', APNS_TEAM_ID: 'T' }), /on=true/);
  });
});
