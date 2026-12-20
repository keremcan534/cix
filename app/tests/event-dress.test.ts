/// <reference types="node" />
// What a room wears while its event runs (data/event-dress): every theme but Sade has a whole set (frame, its moving
// sheet, voice wave, bubble, background), Sade and a theme this app doesn't know dress nothing, and the event's ids are
// never mistaken for a shop item's. The room asks the running event alone, so the end brings everything back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { COSMETICS } from '@/data/catalog';
import { EVENT_DRESS, eventDressId, eventThemeOf } from '@/data/event-dress';
import { THEMES, THEME_LOOK, guideRules } from '@/lib/events';

const APP = resolve(import.meta.dirname, '..');
const read = (p: string) => readFileSync(resolve(APP, 'src', p), 'utf8');

test('Sade dışında her temanın takımı ve görselleri var', () => {
  assert.deepEqual(Object.keys(EVENT_DRESS).sort(), THEMES.map((t) => t.id).filter((t) => t !== 'sade').sort());
  for (const t of Object.keys(EVENT_DRESS)) {
    for (const f of [`tema/cerceve-${t}.webp`, `tema/cerceve-kareler-${t}.webp`, `tema/dalga-${t}.webp`, `tema/balon-${t}.webp`, `etkinlik-oda-${t}.jpg`]) {
      assert.ok(existsSync(resolve(APP, 'assets/events', f)), f);
    }
    const { frame, bubble } = EVENT_DRESS[t];
    assert.ok(frame.hole > 0.2 && frame.hole < 0.3, t);
    assert.ok(bubble.t + bubble.b < bubble.h, t);
  }
  for (const t of THEMES) assert.ok(THEME_LOOK[t.id].blurb.length > 10, t.id);
});

test('Sade, etkinlik yokken ve bilinmeyen tema: herkes kendi eşyasıyla', () => {
  for (const t of ['sade', null, undefined, 'gelecek-tema', 'toString', '__proto__']) assert.equal(eventDressId(t), undefined);
  for (const id of ['etkinlik:sade', 'etkinlik:toString', 'fr-altin', null, undefined]) assert.equal(eventThemeOf(id), null);
  for (const t of Object.keys(EVENT_DRESS)) assert.equal(eventThemeOf(eventDressId(t)), t);
  for (const c of COSMETICS) assert.equal(eventThemeOf(c.id), null);
});

test('oda takımı yalnız süren etkinlikten okur, hiçbir yere yazmaz', () => {
  const room = read('components/room/live-room.tsx');
  assert.match(room, /const eventDress = real \? eventDressId\(centreEvents\?\.running\?\.theme\) : undefined;/);
  assert.doesNotMatch(room, /(equip|patch|save|set)\w*\([^)]*eventDress/);
});

test('rehberin sayıları: sunucununki, eski sunucuda varsayılan', () => {
  assert.deepEqual(guideRules(null), { lead: 30, max: 180, grace: 15, early: 10, strikes: 3, blockDays: 14, reminders: ['hour', 'quarter', 'start'] });
  const r = guideRules({ minLeadMinutes: 60, graceMinutes: 20, strikeLimit: 2, blockDays: 7, reminders: [] });
  assert.deepEqual([r.lead, r.grace, r.strikes, r.blockDays, r.reminders], [60, 20, 2, 7, []]);
});
