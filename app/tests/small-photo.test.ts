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

// components/photo asks for the small copy only when its style gives the box in numbers (a '100%' side is the
// layout's to decide): the Odalar row's cover filled its 74 dp frame with '100%' and every row loaded the whole cover.
test('Odalar oda satırının kapağı küçük istenir: ölçüsü sayıyla, çerçevesi kadar', () => {
  const src = readFileSync(resolve(import.meta.dirname, '../src/app/(tabs)/index.tsx'), 'utf8');
  const row = src.slice(src.indexOf('function RoomRowBody'));
  const name = row.match(/<Photo uri=\{room\.cover\} kind="cover" seed=\{room\.id\} style=\{styles\.(\w+)\} \/>/)?.[1];
  assert.ok(name, 'satırın kapağı bulunamadı');
  const side = (style: string, key: 'width' | 'height') => {
    const body = src.match(new RegExp(`\\n  ${style}: \\{([^}]*)\\}`))?.[1] ?? '';
    const v = body.match(new RegExp(`\\b${key}: ([\\w'%.]+)`))?.[1] ?? '';
    return /^\d+$/.test(v) ? Number(v) : Number(src.match(new RegExp(`\\bconst ${v} = (\\d+);`))?.[1]);
  };
  const cover = { width: side(name, 'width'), height: side(name, 'height') };
  assert.ok(Number.isFinite(cover.width) && Number.isFinite(cover.height), `kapağın ölçüsü sayı değil (${name})`);
  assert.deepEqual(cover, { width: side('coverFrame', 'width'), height: side('coverFrame', 'height') }, 'kapak çerçevesi kadar');
  for (const density of [2, 2.625, 3, 3.5]) assert.equal(smallPhoto(at('roomcover', 'x.jpg'), Math.max(cover.width, cover.height), density), `${at('roomcover', 'x.jpg')}?w=320`);
});

test('sunucu aynı adreslere küçük resim üretir', () => {
  const src = readFileSync(resolve(import.meta.dirname, '../../server/api/thumbs.mjs'), 'utf8');
  assert.match(src, /const PHOTO = \/\^\(avatar\|roomcover\)/);
  assert.match(src, /THUMB_PX = 320/);
});
