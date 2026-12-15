/// <reference types="node" />
// The room pill on a profile's cover ("Şu an odada", owners 4 Dec 2026). Owners, 15 Dec 2026: on the profiles of
// people who follow them the pill showed but a tap did nothing ("karşılıklı takipten sonra oda hapı artık basılamıyor").
// The name row rises over the cover's bottom edge, right where the pill sits; with a purchased frame it gets a zIndex,
// which makes it a real view on the phone, and its empty space swallowed the tap. The row (and the name column's top
// padding) let touches through (box-none), so the pill under them always takes its tap, framed or not.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { followRoute } from '@/data/presence';

const screen = readFileSync(resolve(import.meta.dirname, '../src/app/kullanici/[id].tsx'), 'utf8');
const coverEnd = screen.indexOf('</Pressable>', screen.indexOf('<CoverPills at="bottom">'));

describe('Profil kapağındaki oda hapı', () => {
  test('hap kapağın içinde, dokununca o odaya kişiyi takip ederek gider', () => {
    assert.ok(screen.indexOf('<CoverPills at="bottom">') > screen.indexOf('style={[styles.cover'), 'hap kapağın içinde');
    assert.match(screen, /<RoomPill title=\{roomPill\.title\} locked=\{roomPill\.locked\} onPress=\{roomPill\.go\} \/>/);
    assert.match(screen, /go: \(\) => router\.push\(followRoute\(presence\.roomId, user\.id\)\)/);
    assert.deepEqual(followRoute('4bc135b0-556e-4d07-9ad3-f9996bd8e525', 'u1'), { pathname: '/oda/[id]', params: { id: '4bc135b0-556e-4d07-9ad3-f9996bd8e525', via: 'u1' } });
  });

  test('kapağın üstüne binen isim satırı hapın dokunuşunu yutmaz (çerçeveli de, çerçevesiz de)', () => {
    // The row still rises over the cover (that is why it must let touches through).
    assert.match(screen, /idRow: \{[^}]*marginTop: -AVATAR_UP/);
    const row = screen.slice(coverEnd).match(/<View style=\{\[styles\.idRow[^>]*>/)?.[0] ?? '';
    assert.ok(row, 'isim satırı kapaktan sonra');
    assert.match(row, /framed && \{ zIndex: 2 \}/, 'çerçeve satırı öne alır');
    assert.match(row, /pointerEvents="box-none"/, 'satırın boş yeri dokunuşu kapağa geçirir');
    assert.match(screen, /<View style=\{styles\.idText\} pointerEvents="box-none">/, 'isim sütununun üst boşluğu da');
  });
});
