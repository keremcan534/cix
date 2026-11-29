// Oda mesaj çevirisi without GOOGLE_TRANSLATE_KEY (rank-translate.mjs): the right stays "Yakında" and a request is
// refused, nothing is sent anywhere.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi();

describe('Çeviri anahtarı yokken', () => {
  test('çeviri Yakında; istek reddedilir', async () => {
    const u = await h.signUp('Anahtarsız');
    const m = (await h.call('GET', '/api/ranks/privilege-matrix', null, u.session))[1];
    assert.equal(m.privileges.find((p) => p.key === 'RANK_ROOM_TRANSLATION').soon, true);
    const [st, j] = await h.call('POST', '/api/translate', { text: 'Hi', place: 'room', opId: `tr-${rnd(8)}` }, u.session);
    assert.deepEqual([st, j.code], [403, 'privilege_soon']);
  });
});
