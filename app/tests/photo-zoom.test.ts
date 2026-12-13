// The full-screen photo (components/photo-viewer, lib/photo-zoom): shown whole, never cropped; enlarged by two fingers
// within limits; moved only inside its edges; a double tap and a downward swipe.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { MAX_ZOOM, DOUBLE_TAP_ZOOM, backdropFade, clampOffset, clampZoom, containSize, doubleTap, pinch, swipeCloses } from '@/lib/photo-zoom';

const box = { width: 400, height: 800 };

describe('Tam ekran fotoğraf', () => {
  test('dikey ve yatay fotoğraf bütün görünür, oranı korunur', () => {
    const tall = containSize({ width: 960, height: 1280 }, box);
    assert.equal(tall.width, 400);
    assert.ok(Math.abs(tall.height - 400 * (1280 / 960)) < 1e-9);
    const wide = containSize({ width: 1280, height: 720 }, box);
    assert.equal(wide.width, 400);
    assert.ok(Math.abs(wide.height - 225) < 1e-9);
    // A very tall one fits by its height.
    const strip = containSize({ width: 500, height: 2000 }, box);
    assert.equal(strip.height, 800);
    assert.equal(strip.width, 200);
    for (const d of [tall, wide, strip]) assert.ok(d.width <= box.width && d.height <= box.height);
  });

  test('boyutu bilinmeyen fotoğraf ekran kadar çizilir', () => {
    assert.deepEqual(containSize({ width: 0, height: 0 }, box), box);
  });

  test('yakınlaştırma 1 ile üst sınır arasında kalır', () => {
    assert.equal(clampZoom(0.3), 1);
    assert.equal(clampZoom(2), 2);
    assert.equal(clampZoom(50), MAX_ZOOM);
    assert.equal(clampZoom(Number.NaN), 1);
  });

  test('kaydırma fotoğrafın kenarını ekranın içine sokmaz', () => {
    const drawn = { width: 400, height: 225 };
    // Unenlarged: no move at all.
    assert.deepEqual(clampOffset({ x: 80, y: -50 }, 1, drawn, box), { x: 0, y: 0 });
    // Twice the size: 800 wide (200 over each side), 450 high (still shorter than the screen: no vertical move).
    assert.deepEqual(clampOffset({ x: 500, y: 300 }, 2, drawn, box), { x: 200, y: 0 });
    assert.deepEqual(clampOffset({ x: -150, y: 0 }, 2, drawn, box), { x: -150, y: 0 });
  });

  test('iki parmak açılınca büyür, parmakların altındaki nokta yerinde kalır', () => {
    const drawn = containSize({ width: 960, height: 1280 }, box);
    const start = { scale: 1, offset: { x: 0, y: 0 } };
    const focal = { x: 50, y: -40 };
    const next = pinch(start, 2, focal, focal, drawn, box);
    assert.equal(next.scale, 2);
    // The photo point that was under the fingers ((50,-40) at zoom 1) is still under them.
    assert.ok(Math.abs(next.offset.x + 50 * 2 - focal.x) < 1e-9);
    assert.ok(Math.abs(next.offset.y + -40 * 2 - focal.y) < 1e-9);
    // Pinching in past the whole photo stops at it, centred.
    const back = pinch(next, 0.1, focal, focal, drawn, box);
    assert.equal(back.scale, 1);
    assert.deepEqual(back.offset, { x: 0, y: 0 });
  });

  test('çift dokunuş büyütür, ikinci çift dokunuş geri alır', () => {
    const drawn = containSize({ width: 960, height: 1280 }, box);
    const z = doubleTap(1, { x: 0, y: 0 }, drawn, box);
    assert.equal(z.scale, DOUBLE_TAP_ZOOM);
    assert.deepEqual(z.offset, { x: 0, y: 0 });
    const off = doubleTap(1, { x: 100, y: 50 }, drawn, box);
    assert.ok(off.offset.x < 0 && off.offset.y < 0);
    assert.deepEqual(doubleTap(z.scale, { x: 100, y: 50 }, drawn, box), { scale: 1, offset: { x: 0, y: 0 } });
  });

  test('aşağı kaydırınca kapanır, büyütülmüşken kapanmaz', () => {
    assert.equal(swipeCloses(1, 150, 0.2), true);
    assert.equal(swipeCloses(1, 30, 1.5), true);
    assert.equal(swipeCloses(1, 40, 0.2), false);
    assert.equal(swipeCloses(2, 400, 3), false);
  });

  test('sürüklerken arka plan açılır ama tamamen kaybolmaz', () => {
    assert.equal(backdropFade(0, 800), 1);
    assert.equal(backdropFade(400, 800), 0.5);
    assert.equal(backdropFade(5000, 800), 0.3);
  });
});
