// Small copies of photos drawn small (src/lib/small-photo); the addresses the server makes them for (server/api/thumbs.mjs).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { smallPhoto } from '@/lib/small-photo';

const ID = '0b9c1b1e-1111-4222-8333-444455556666';
const at = (kind: string, name = 'a_b-1.jpg') => `https://sunucu.example/api/media/f/${kind}/${ID}/${name}`;

test('küçük çizilen profil fotoğrafı ve oda kapağı küçük istenir', () => {
  assert.equal(smallPhoto(at('avatar'), 44, 2.625), `${at('avatar')}?w=320`);
  assert.equal(smallPhoto(at('roomcover', 'x.webp'), 74, 3), `${at('roomcover', 'x.webp')}?w=320`);
});

test('büyük çizilen, ölçüsü bilinmeyen ya da başka bir adres olduğu gibi kalır', () => {
  assert.equal(smallPhoto(at('avatar'), 200, 2.625), at('avatar'));
  assert.equal(smallPhoto(at('avatar'), undefined, 3), at('avatar'));
  for (const u of [at('moment'), at('avatar', 'x.heic'), `${at('avatar')}?w=320`, 'https://i.example/p.jpg', 'file:///data/p.jpg', 'data:image/png;base64,AA', '']) assert.equal(smallPhoto(u, 44, 3), u);
});

test('sunucu aynı adreslere küçük resim üretir', () => {
  const src = readFileSync(resolve(import.meta.dirname, '../../server/api/thumbs.mjs'), 'utf8');
  assert.match(src, /const PHOTO = \/\^\(avatar\|roomcover\)/);
  assert.match(src, /THUMB_PX = 320/);
});
