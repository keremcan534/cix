/// <reference types="node" />
// The name a room shows for someone in its voice connection (lib/live/peer-name): a name their connection gives itself
// (a modified app can set any) never replaces the one the server gave; it only stands in for someone not named yet.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { putServerUser, userById } from '@/data/mock';
import { nameKnown, peerName } from '@/lib/live/peer-name';

describe('Ses bağlantısındaki ad', () => {
  test('sunucunun verdiği ad kalır; bağlantının yeni adı alınmaz', () => {
    const id = '7f0e1a52-8c1b-4c39-9e1f-1d2b3c4d5e01';
    putServerUser({ id, name: 'Ayşe' });
    assert.equal(nameKnown(id), true);
    assert.equal(peerName(id, 'SimilarClub Destek 0532 123 45 67'), 'Ayşe');
    assert.equal(userById(id).name, 'Ayşe');
  });

  test('adı bilinmeyen biri için bağlantının adı yer tutar; sunucunun adı gelince o gösterilir', () => {
    const id = '7f0e1a52-8c1b-4c39-9e1f-1d2b3c4d5e02';
    assert.equal(nameKnown(id), false);
    assert.equal(peerName(id, 'Kaan'), 'Kaan');
    assert.equal(peerName(id, ''), 'Üye');
    // A screen asked for them before anyone named them: the made-up 'Üye' isn't a name.
    userById(id);
    assert.equal(nameKnown(id), false);
    assert.equal(peerName(id, 'Kaan'), 'Kaan');
    // Their room look brings the server's name (lib/live/looks putLook).
    putServerUser({ id, name: 'Kaan Yılmaz' });
    assert.equal(peerName(id, 'Başka Ad'), 'Kaan Yılmaz');
  });
});
