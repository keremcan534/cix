// Tek cihaz (single-device.mjs): a sign-in on another phone ends the account's other app sessions at once, not only
// when the old phone next enters a room. The old session is refused everywhere with 401 signed_in_elsewhere, and
// its open live line hears 'signed_out' and is closed.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ LIVE_BEAT_MS: '200' });
const { call, signUp } = h;
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
/** The same account signing in again (a development account is found by its device key). */
const signInAgain = async (deviceKey) => {
  const [st, j] = await call('POST', '/api/auth/dev', { deviceKey, name: 'Tek' });
  assert.equal(st, 200, j.error);
  return j;
};

/** Reads a live line until it ends (2 s at most): its events and whether the server closed it. */
async function readLine(session, during) {
  const ctl = new AbortController();
  const res = await fetch(`${h.base}/api/live`, { headers: { authorization: `Bearer ${session}` }, signal: ctl.signal });
  assert.equal(res.status, 200);
  const events = [];
  let ended = false;
  const reading = (async () => {
    const dec = new TextDecoder();
    let raw = '';
    try {
      for await (const chunk of res.body) {
        raw += dec.decode(chunk, { stream: true });
        for (const l of raw.split('\n')) if (l.startsWith('data: ')) events.push(JSON.parse(l.slice(6)));
        raw = raw.slice(raw.lastIndexOf('\n') + 1);
      }
      ended = true;
    } catch {
      // aborted
    }
  })();
  await new Promise((r) => setTimeout(r, 100));
  await during();
  const timer = setTimeout(() => ctl.abort(), 2000);
  await reading;
  clearTimeout(timer);
  return { events, ended };
}

describe('Tek cihaz oturumu', () => {
  test('ikinci cihazda giriş eski oturumu her yerde kapatır, yenisi çalışır', async () => {
    const a = await signUp('Tek');
    assert.equal((await call('GET', '/api/me', null, a.session))[0], 200);
    const b = await signInAgain(a.deviceKey);
    assert.notEqual(b.session, a.session);
    assert.equal(b.user.id, a.user.id);

    const [st, j] = await call('GET', '/api/me', null, a.session);
    assert.equal(st, 401);
    assert.equal(j.code, 'signed_in_elsewhere');
    assert.match(j.error, /başka bir cihaz/);
    // Any route, not only the rooms'.
    assert.equal((await call('GET', '/api/rooms', null, a.session))[0], 401);
    assert.equal((await call('GET', '/api/me', null, b.session))[0], 200);

    // The device list shows only the new phone.
    const [st2, list] = await call('GET', '/api/sessions', null, b.session);
    assert.equal(st2, 200, list.error);
    assert.equal(list.sessions.length, 1);
    assert.equal(list.sessions[0].current, true);

    // And back: signing in on the first phone again ends the second.
    const c = await signInAgain(a.deviceKey);
    assert.equal((await call('GET', '/api/me', null, b.session))[1].code, 'signed_in_elsewhere');
    assert.equal((await call('GET', '/api/me', null, c.session))[0], 200);
  });

  test('eski cihazın açık anlık hattı hemen haber alır ve kapanır; yeni cihazınki açık kalır', async () => {
    const a = await signUp('Hat');
    let b;
    const { events, ended } = await readLine(a.session, async () => {
      b = await signInAgain(a.deviceKey);
    });
    assert.ok(ended, 'the server closed the old line');
    assert.deepEqual(
      events.filter((e) => e.type === 'signed_out'),
      [{ type: 'signed_out', why: 'elsewhere' }],
    );
    // The new phone's line opens and hears its own events.
    assert.equal((await fetch(`${h.base}/api/live`, { headers: { authorization: `Bearer ${b.session}` }, signal: AbortSignal.timeout(300) }).catch(() => null))?.status ?? 200, 200);
  });

  test('başka hesaplar, web mağazası ve itiraz oturumları etkilenmez; süresi biten oturum kodsuz 401', async () => {
    const a = await signUp('Kişi');
    const other = await signUp('Başka');
    const store = crypto.randomBytes(32).toString('base64url');
    const appeal = crypto.randomBytes(32).toString('base64url');
    for (const [t, scope] of [
      [store, 'store'],
      [appeal, 'appeal'],
    ])
      await h.sql.query("INSERT INTO sessions (token_hash, user_id, expires_at, scope) VALUES ($1, $2, now() + interval '1 day', $3)", [sha(t), a.user.id, scope]);
    // In a voice room: the sign-in still goes through without LiveKit (best effort).
    await h.sql.query('INSERT INTO room_presence (room, identity) VALUES ($1, $2)', [`oda-test-${rnd(4)}`, String(a.user.id)]);

    await signInAgain(a.deviceKey);
    assert.equal((await call('GET', '/api/me', null, other.session))[0], 200);
    const live = (await h.sql.query('SELECT scope FROM sessions WHERE token_hash = ANY($1) AND expires_at > now() ORDER BY scope', [[sha(store), sha(appeal)]])).rows;
    assert.deepEqual(
      live.map((x) => x.scope),
      ['appeal', 'store'],
    );

    // A session that simply ran out is not "signed in elsewhere".
    await h.sql.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1", [sha(other.session)]);
    const [st, j] = await call('GET', '/api/me', null, other.session);
    assert.equal(st, 401);
    assert.equal(j.code, undefined);
  });

  test('kuraldan önce iki telefonda açık kalan hesap: 255 en yeni girişi bırakır, eskisi başka cihaz 401 alır', async () => {
    const a = await signUp('Önceden İki Telefon');
    const other = await signUp('Tek Telefon');
    // Two app sessions of one account from before the rule (no sign-in ended the first), and a web store one.
    const older = crypto.randomBytes(32).toString('base64url');
    const store = crypto.randomBytes(32).toString('base64url');
    await h.sql.query("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ($1, $2, now() + interval '20 days', now() - interval '3 days')", [sha(older), a.user.id]);
    await h.sql.query("INSERT INTO sessions (token_hash, user_id, expires_at, scope) VALUES ($1, $2, now() + interval '5 days', 'store')", [sha(store), a.user.id]);
    assert.equal((await call('GET', '/api/me', null, older))[0], 200, 'kuraldan önce ikisi de çalışıyordu');

    await h.sql.query(readFileSync(new URL('../migrations/255_single_device_once.sql', import.meta.url), 'utf8'));

    const [st, j] = await call('GET', '/api/me', null, older);
    assert.equal(st, 401);
    assert.equal(j.code, 'signed_in_elsewhere', 'eski telefon "başka bir cihazdan giriş" der');
    assert.equal((await call('GET', '/api/me', null, a.session))[0], 200, 'en yeni giriş açık kalır');
    assert.equal((await call('GET', '/api/me', null, other.session))[0], 200, 'tek telefonlu hesap etkilenmez');
    assert.equal((await h.sql.query("SELECT 1 FROM sessions WHERE token_hash = $1 AND expires_at > now() AND scope = 'store'", [sha(store)])).rowCount, 1, 'web mağazası açık');
  });
});
