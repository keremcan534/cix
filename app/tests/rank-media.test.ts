// Rütbe görselleri on the phone (lib/rank-media): the server's answers about the animated profile photo, a room's
// animated cover and the Rütbe background are read defensively (a malformed one is "none", never a crash), a locked
// right says what opens it, and only a short video or a GIF is sent.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { lockText, movingFace, parseAnimatedAvatar, parseLimits, parseMediaRight, sourceType } from '@/lib/rank-media';
import { parseRoomDecor } from '@/lib/room-decor';

describe('Rütbe görselleri', () => {
  test('hareketli profil fotoğrafı yanıtı', () => {
    const v = parseAnimatedAvatar({
      right: { status: 'available', available: true, active: true, requiredRank: 2, requiredRankName: 'Vikont' },
      url: 'https://x.example/api/media/f/animavatar/a/b.webp',
      shown: true,
      limits: { maxSeconds: 4, maxKb: 2048, maxPx: 256 },
    });
    assert.deepEqual(v, {
      right: { status: 'available', available: true, active: true, requiredRank: 2, requiredRankName: 'Vikont' },
      url: 'https://x.example/api/media/f/animavatar/a/b.webp',
      shown: true,
      limits: { maxSeconds: 4, maxKb: 2048, maxPx: 256 },
    });
    // Malformed: none, with safe defaults.
    assert.equal(parseAnimatedAvatar(null), null);
    assert.equal(parseAnimatedAvatar({ url: 'x' }), null);
    const odd = parseAnimatedAvatar({ right: { status: 'nope', requiredRank: 9 }, url: 'javascript:alert(1)', shown: true, limits: { maxSeconds: -1 } });
    assert.deepEqual(odd, { right: { status: 'soon', available: false, active: false, requiredRank: null, requiredRankName: null }, url: null, shown: false, limits: { maxSeconds: 5, maxKb: 3072, maxPx: 512 } });
    assert.deepEqual(parseLimits(undefined), { maxSeconds: 5, maxKb: 3072, maxPx: 512 });
    assert.equal(movingFace('https://a.b/c.webp'), 'https://a.b/c.webp');
    assert.equal(movingFace(42), null);
    assert.equal(movingFace('file:///x.webp'), null);
  });

  test('kilitli hakkın sözü', () => {
    const r = (status: string, extra = {}) => parseMediaRight({ status, requiredRank: 3, requiredRankName: 'Kont', ...extra });
    assert.equal(lockText(r('rank_required'), null), 'Kont ve üzeri rütbelerde açılır.');
    assert.equal(lockText(r('rank_required'), 'Dük'), 'Dük ve üzeri rütbelerde açılır.');
    assert.equal(lockText(r('rank_required', { requiredRank: null, requiredRankName: null }), null), 'Şu an hiçbir rütbede açık değil.');
    assert.match(lockText(r('expired'), null), /yenile/);
    assert.match(lockText(r('suspended'), null), /durduruldu/);
    assert.match(lockText(r('quota_exhausted'), null), /dolu/);
  });

  test('yalnız kısa video ve GIF gönderilir', () => {
    assert.equal(sourceType('file:///a/b.MOV'), 'video/quicktime');
    assert.equal(sourceType('file:///a/b.mp4?x=1'), 'video/mp4');
    assert.equal(sourceType('file:///a/b', 'image/gif'), 'image/gif');
    assert.equal(sourceType('file:///a/b.webm'), 'video/webm');
    assert.equal(sourceType('file:///a/b.jpg'), null);
    assert.equal(sourceType('file:///a/b', 'image/png'), null);
  });

  test('dinamik oda kapağı: yeni sunucunun alanları, eski sunucuda yok', () => {
    const base = { level: 3, canEdit: true, owner: true, free: [], paid: { on: true, items: [] }, custom: { on: true } };
    const d = parseRoomDecor({ ...base, cover: { url: 'https://x.example/c.jpg', animUrl: 'https://x.example/c.webp', animShown: true, right: { status: 'quota_exhausted', available: true, requiredRank: 3 }, limits: { maxSeconds: 5, maxKb: 3072, maxPx: 512 } } });
    assert.deepEqual([d.cover.url, d.cover.animUrl, d.cover.animShown, d.cover.right?.status, d.cover.right?.requiredRank], ['https://x.example/c.jpg', 'https://x.example/c.webp', true, 'quota_exhausted', 3]);
    const old = parseRoomDecor({ ...base, cover: { url: null } });
    assert.deepEqual([old.cover.animUrl, old.cover.animShown, old.cover.right], [null, false, null]);
    const bad = parseRoomDecor({ ...base, cover: { url: null, animUrl: 7, animShown: true, right: 'x' } });
    assert.deepEqual([bad.cover.animUrl, bad.cover.animShown, bad.cover.right], [null, false, null]);
  });

  test('rütbeyle özel arka plan: süre rütbeden mi, sahibin hakkı; eski sunucuda yok', () => {
    const base = { level: 3, canEdit: true, owner: true, free: [], paid: { on: true, items: [] }, cover: { url: null } };
    const d = parseRoomDecor({ ...base, custom: { on: true, price: 5000, days: 30, until: '2027-01-01T00:00:00.000Z', url: 'https://x.example/b.png', rank: true, rankRight: { status: 'quota_exhausted', available: true, requiredRank: 4 } } });
    assert.deepEqual([d.custom.rank, d.custom.rankRight?.status, d.custom.rankRight?.requiredRank], [true, 'quota_exhausted', 4]);
    const old = parseRoomDecor({ ...base, custom: { on: true, price: 5000, days: 30 } });
    assert.deepEqual([old.custom.rank, old.custom.rankRight], [false, null]);
  });
});
