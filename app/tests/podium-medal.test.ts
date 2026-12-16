// The room's Cömertlik/Yankı podium (components/room/contrib-board): the place medal and the first place's crown keep
// off a worn frame's ornaments (owners, 16 Dec 2026: the "1" medal covered the animal's face at the foot of a frame).
// lib/seat-cell artOverhang says how far a picture frame reaches past the face; the medal hangs under that.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { FRAME_ART_SIZES } from '@/data/frame-art';
import { ART_BREATHE, artFit, artOverhang } from '@/lib/seat-cell';

// The podium's face sizes (lib/room-contrib podiumLayout: 40–68 for 2nd/3rd, 48–88 for the first).
const FACES = [40, 48, 56, 68, 76, 88];

describe('artOverhang', () => {
  test('every picture frame: the reach past the face covers its drawn part, breathing included', () => {
    for (const [id, art] of Object.entries(FRAME_ART_SIZES)) {
      for (const size of FACES) {
        const { frame } = artFit(art, size, 1.8);
        const out = artOverhang(art, size, 1.8);
        assert.ok(out.below >= frame * art.reach.bottom * ART_BREATHE - size / 2, `${id} ${size}: below`);
        assert.ok(out.above >= frame * art.reach.top * ART_BREATHE - size / 2, `${id} ${size}: above`);
        // A frame that hangs below the photo gets a real gap (the bug: the medal sat on its foot).
        assert.ok(out.below > 0, `${id} ${size}: reaches below the photo`);
        assert.ok(out.below < size, `${id} ${size}: sane`);
      }
    }
  });

  test('a remote frame drawn only in its upper half reaches nothing below', () => {
    const out = artOverhang({ hole: 0.25, reach: { x: 0.45, top: 0.5, bottom: 0.26 } }, 60, 1.8);
    assert.equal(out.below, 0);
    assert.ok(out.above > 0);
  });
});

describe('the podium keeps medal and crown off the frame', () => {
  const src = readFileSync(resolve(import.meta.dirname, '../src/components/room/contrib-board.tsx'), 'utf8');
  test('the medal is placed from the frame overhang, not on the photo rim alone', () => {
    assert.match(src, /framedOverhang\(who\.frame, face\)/);
    assert.match(src, /out\.below > 0 \? face \+ out\.below \+ MEDAL_CLEAR/);
    assert.doesNotMatch(src, /bottom: -medal \/ 2 - 2/);
  });
  test('the crown rises over the frame top', () => {
    assert.match(src, /out\.above > 0 && \{ marginBottom: out\.above \+ MEDAL_CLEAR \}/);
  });
});
