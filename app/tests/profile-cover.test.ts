/// <reference types="node" />
// Kapak resmi: the wide picture at the top of a profile, set apart from the profile photo (server PATCH /api/me
// coverUrl). None set, the profile photo is shown there; an older server sends no field and nothing changes.
import { register } from 'node:module';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

type ServerMe = import('../src/lib/api.ts').ServerMe;
const { coverOf, meFromServer } = await import('@/lib/live/profile');
const src = (p: string) => readFileSync(resolve(import.meta.dirname, '../src', p), 'utf8');
const ME: ServerMe = { id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Zeynep', coins: 0, diamonds: 0, createdAt: '2026-10-02T09:00:00.000Z', username: null, gender: null, age: 32, city: null, bio: '', interests: [], avatarUrl: 'https://cdn.test/a.jpg' };

describe('Kapak resmi', () => {
  test('sunucunun kapağı okunur; yoksa ya da bozuksa kapak yok', () => {
    assert.equal(coverOf('https://cdn.test/c.jpg'), 'https://cdn.test/c.jpg');
    for (const bad of [null, undefined, '', 'javascript:x', 12, {}]) assert.equal(coverOf(bad), undefined, String(bad));
  });

  test('kendi profilim: kapak alanı varsa alınır, kaldırılmışsa gider, eski sunucuda dokunulmaz', () => {
    assert.equal(meFromServer({ ...ME, coverUrl: 'https://cdn.test/c.jpg' }).cover, 'https://cdn.test/c.jpg');
    const off = meFromServer({ ...ME, coverUrl: null });
    assert.ok('cover' in off && off.cover === undefined, 'kaldırılan kapak gider');
    assert.equal('cover' in meFromServer(ME), false, 'eski sunucu: bilinen kapak kalır');
  });

  test('profil: kapak varsa kapak, yoksa profil fotoğrafı; düzenleme yalnız benim profilimde', () => {
    const screen = src('app/kullanici/[id].tsx');
    assert.match(screen, /const shownPhoto = coverPic \?\? facePhoto;/);
    assert.match(screen, /\{coverPic \? \(\s*<CoverPhoto uri=\{coverPic\} cover \/>/);
    // Someone else's avatar opens their profile photo, never the cover (owners, 20 Dec 2026).
    assert.match(screen, /setViewing\(facePhoto\) : undefined\} disabled=\{!facePhoto\} accessibilityLabel="Profil fotoğrafını büyüt"/);
    assert.match(screen, /\{isMe && <CoverEditPill /);
    assert.match(screen, /uploadCover\(asset\)/);
    assert.match(screen, /removeCover\(\)/);
  });
});
