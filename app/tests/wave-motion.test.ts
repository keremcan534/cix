/// <reference types="node" />
// The Skia voice waves' moving shapes (lib/wave-motion, drawn by components/room/wave-skia): every shape keeps to its
// band, so a wave never leaves the seat's reach past the face, never runs onto the photo from outside, and inside a
// picture frame's hole stays on the photo's rim. Checked over many frames and loudnesses.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ringOf, ringReach, seatRoom, RING_GAP } from '@/lib/seat-cell';
import { ANIM_FACE, ANIM_LINE, ANIM_OUT, along, animScale, bar, beat, flow, insideBand, jag, motes, outsideBand, talkLevel, thump } from '@/lib/wave-motion';

const TIMES = Array.from({ length: 240 }, (_, i) => i * 41.7);
const AMPS = [0, 0.13, 0.5, 0.87, 1];
const inUnit = (x: number) => x >= 0 && x <= 1;

describe('Ses dalgaları: Skia çizimlerinin sınırları', () => {
  test('koltukta: dalga yüzün dışında başlar, en çok koltuğun payı kadar dışarı gider', () => {
    for (const size of [40, 48, 52, 60, 64, 72]) {
      const reach = ringReach(size, seatRoom(size, 76));
      const w = ringOf(size, reach).width;
      const { side, band } = outsideBand(size, reach, w, RING_GAP);
      assert.ok(side >= size + 2 * reach && side <= size + 2 * Math.max(reach, RING_GAP + w + 1) + 1);
      // At rest the ring's inner edge is just off the photo; at full voice its outer edge is at the reach's edge (a seat
      // with less room than the ring itself: the ring at rest and 1 px, as the plain ring has always been drawn).
      assert.equal(along(band, 0) - w / 2, size / 2 + RING_GAP);
      const most = Math.max(reach, RING_GAP + w + 1);
      assert.ok(along(band, 1) + w / 2 <= size / 2 + most + 1e-9, `${size}: ${along(band, 1) + w / 2} > ${size / 2 + most}`);
      assert.ok(along(band, 1) + w / 2 <= side / 2, 'tuvalin içinde');
      assert.equal(along(band, 7), along(band, 1), 'bant dışına çıkmaz');
    }
  });

  test('resimli çerçevede: dalga deliğin kenarında, içeri az gider', () => {
    for (const disc of [36, 44, 52]) {
      const { side, band } = insideBand(disc, 3);
      assert.equal(side, disc);
      assert.equal(band.dir, -1);
      assert.ok(along(band, 0) + band.w / 2 <= disc / 2, 'deliğin içinde');
      assert.ok(along(band, 1) - band.w / 2 >= (disc / 2) * 0.75, 'en çok fotoğrafın yarıçapının dörtte biri');
    }
  });

  test('ses dalgası, ekolayzır, kıvılcımlar ve konuşma örneği hep 0..1 içinde', () => {
    for (const t of TIMES) {
      assert.ok(inUnit(talkLevel(t)));
      assert.ok(inUnit(thump(t, 1500)));
      for (const k of [0, 1] as const) {
        const q = beat(t, 1500, k);
        assert.ok(q === -1 || inUnit(q));
      }
      for (const amp of AMPS) {
        for (let i = 0; i < 24; i += 1) {
          assert.ok(inUnit(flow((i / 24) * Math.PI * 2, t, amp, 0)));
          assert.ok(inUnit(bar(i, 24, t, amp)));
          assert.ok(inUnit(jag(i, Math.floor(t / 70), 1, amp)));
        }
      }
    }
  });

  test('ses dalgasının çizgisi yüzün çevresinde kapanır; sessizken sakin, konuşurken dalgalı', () => {
    const spread = (amp: number) => {
      const xs = Array.from({ length: 96 }, (_, i) => flow((i / 96) * Math.PI * 2, 1234, amp, 0));
      return Math.max(...xs) - Math.min(...xs);
    };
    for (const t of TIMES) assert.ok(Math.abs(flow(0, t, 0.7, 0) - flow(Math.PI * 2, t, 0.7, 0)) < 1e-9, 'dikiş yok');
    assert.ok(spread(1) > spread(0.05) * 3);
    // Louder, higher bars on the whole.
    const mean = (amp: number) => TIMES.reduce((m, t) => m + bar(3, 24, t, amp), 0) / TIMES.length;
    assert.ok(mean(1) > mean(0.1) + 0.2);
  });

  test('yıldız tozu: her seferinde aynı tanecikler, hepsi kendi sınırında', () => {
    assert.deepEqual(motes(12, 3), motes(12, 3));
    for (const m of motes(42, 3)) {
      assert.ok(inUnit(m.out) && m.size >= 0.55 && m.size <= 1 && Math.abs(m.speed) < 0.002);
    }
  });
});

describe('Hareketli halka (30 hareketli dalga): yüzün dışında, erişimin içinde', () => {
  test('koltukta: ışığı tam seste erişimi geçmez, ana çizgisi yüzün hemen dışında; sessizken biraz küçük', () => {
    for (const size of [40, 52, 64, 78, 96]) {
      for (const reach of [5, 7, 9, Math.round(size / 7)]) {
        const { rest, full } = animScale(size, reach);
        const half = size / 2 / ANIM_FACE;
        assert.ok(full * half * ANIM_OUT <= size / 2 + reach + 1e-9, `${size}/${reach}: ışık erişimde`);
        assert.ok(rest <= full, `${size}/${reach}: sesle büyür`);
        if (full * ANIM_LINE * half > size / 2 + 0.5) assert.ok(rest * ANIM_LINE * half > size / 2, `${size}/${reach}: ana çizgi yüzün dışında`);
      }
    }
  });
  test('çerçevenin deliğinde: deliği doldurur, dışına taşmaz', () => {
    const disc = 60;
    const { rest, full } = animScale(disc, 7, true);
    const half = disc / 2 / ANIM_FACE;
    assert.ok(Math.abs(full * half * ANIM_OUT - disc / 2) < 1e-9);
    assert.ok(rest < full);
  });
});
