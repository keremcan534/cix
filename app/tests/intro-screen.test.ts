/// <reference types="node" />
// Açılış ekranı in the app (lib/intro-screen): the server's answer read defensively, the ready pictures are the
// server's and ship with the app, the date line and the big countdown ("1 Gün", "5 Saat"), how
// many times a day a phone shows a poster, and that a fresh "none" from the server wins over a kept poster. The screen
// (components/intro-screen) never asks before the opening is over, and is mounted only for the signed-in app.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { READY_ART } from '../../server/api/intro-rules.mjs';
import { INTRO_ARTS, afterShown, countdownText, daysText, introOf, mayShow, pickIntro, shownOf, trDay, type IntroScreen } from '@/lib/intro-screen';

const answer = {
  id: '7',
  rev: '1764500000000',
  title: 'Hafta Sonu Şenliği',
  eventFrom: '2026-12-01',
  eventTo: '2026-12-26',
  countdownTo: '2026-12-01T17:00:00.000Z',
  countdownLabel: 'Başlangıca kalan',
  link: '/?etkinlik=12',
  imageUrl: null,
  art: 'sahne',
  showText: true,
  seconds: 5,
  skipAfter: 0,
  perDay: 1,
  endsAt: null,
};
const poster = (o: Partial<IntroScreen> = {}) => ({ ...(introOf(answer) as IntroScreen), ...o });

describe('Açılış ekranı', () => {
  test('sunucunun cevabı okunur; bozuk cevap hiç gösterilmez', () => {
    assert.deepEqual(introOf(answer), answer);
    assert.equal(introOf(null), null);
    assert.equal(introOf('x'), null);
    assert.equal(introOf({ ...answer, id: 'abc' }), null, 'kimliksiz');
    assert.equal(introOf({ ...answer, title: '' }), null, 'başlıksız');
    assert.equal(introOf({ ...answer, art: 'yabanci' }), null, 'tanınmayan hazır görsel, yüklü görsel de yok');
    assert.equal(introOf({ ...answer, art: null, imageUrl: 'javascript:alert(1)' }), null);
    assert.equal(introOf({ ...answer, art: null, imageUrl: 'https://cdn.example.com/api/media/f/intro/u/a.webp' })?.imageUrl, 'https://cdn.example.com/api/media/f/intro/u/a.webp');
    // Out-of-range numbers fall back to safe ones; Atla never waits past the end.
    const odd = introOf({ ...answer, seconds: 99, skipAfter: 12, perDay: -1, link: '//evil.example', countdownTo: 'yarın' });
    assert.deepEqual([odd?.seconds, odd?.skipAfter, odd?.perDay, odd?.link, odd?.countdownTo], [5, 5, 0, null, null]);
  });

  test('hazır görseller sunucununkiyle aynı ve uygulamanın içinde', () => {
    assert.deepEqual([...INTRO_ARTS], READY_ART);
    for (const a of INTRO_ARTS) assert.ok(existsSync(new URL(`../assets/acilis/${a}.webp`, import.meta.url)), a);
  });

  test('tarih satırı ve büyük geri sayım', () => {
    assert.equal(daysText(poster()), '1.12.2026 – 26.12.2026');
    assert.equal(daysText(poster({ eventTo: null })), '1.12.2026');
    assert.equal(daysText(poster({ eventFrom: '2026-12-31', eventTo: '2026-12-31' })), '31.12.2026');
    assert.equal(daysText(poster({ eventFrom: null, eventTo: null })), '');
    const at = Date.parse('2026-12-01T17:00:00Z');
    assert.deepEqual(countdownText('2026-12-01T17:00:00Z', at - 30 * 3_600_000), [1, 'Gün'], 'bir günden fazla: "1 Gün"');
    assert.deepEqual(countdownText('2026-12-01T17:00:00Z', at - 3 * 86_400_000 - 5), [3, 'Gün']);
    assert.deepEqual(countdownText('2026-12-01T17:00:00Z', at - 5 * 3_600_000), [5, 'Saat']);
    assert.deepEqual(countdownText('2026-12-01T17:00:00Z', at - 90_000), [2, 'Dakika']);
    assert.deepEqual(countdownText('2026-12-01T17:00:00Z', at - 1000), [1, 'Dakika']);
    assert.equal(countdownText('2026-12-01T17:00:00Z', at), null, 'zamanı gelince sayaç kalkar');
    assert.equal(countdownText(null), null);
  });

  test('günde kaç kez: telefon kendi sayar; değişen afiş baştan sayılır; her açılışta', () => {
    const now = Date.parse('2026-11-30T21:30:00Z'); // 00:30 in Türkiye: already the next day there
    assert.equal(trDay(now), '2026-12-01');
    const p = poster({ perDay: 2 });
    assert.equal(mayShow(p, null, now), true);
    const once = afterShown(p, null, now);
    assert.deepEqual(once, { day: '2026-12-01', key: '7:1764500000000', count: 1 });
    assert.equal(mayShow(p, once, now), true);
    const twice = afterShown(p, once, now);
    assert.equal(twice.count, 2);
    assert.equal(mayShow(p, twice, now), false, 'bugünkü hakkı doldu');
    assert.equal(mayShow(p, twice, now + 86_400_000), true, 'ertesi gün yeniden');
    assert.equal(mayShow({ ...p, rev: '2' }, twice, now), true, 'panelde değişen afiş baştan sayılır');
    assert.equal(afterShown({ ...p, rev: '2' }, twice, now).count, 1);
    assert.equal(mayShow({ ...p, perDay: 0 }, { ...twice, count: 50 }, now), true, 'her açılışta');
    assert.equal(mayShow({ ...p, endsAt: '2026-11-30T21:00:00Z' }, null, now), false, 'bitişi geçmiş saklı afiş gösterilmez');
    assert.deepEqual(shownOf(JSON.parse(JSON.stringify(twice))), twice);
    assert.equal(shownOf({ day: 1 }), null);
  });

  test('sunucunun taze cevabı saklı olanı geçer; cevap gelmediyse saklı olan', () => {
    const kept = poster();
    const other = poster({ id: '8' });
    assert.equal(pickIntro(null, kept), null, 'sunucu "yok" dediyse saklı afiş de gösterilmez');
    assert.equal(pickIntro(other, kept), other);
    assert.equal(pickIntro(undefined, kept), kept, 'cevap yetişmediyse son saklanan');
    assert.equal(pickIntro(undefined, null), null);
  });

  test('ekran açılış animasyonundan sonra, yalnız giriş yapmış uygulamada; açılışı bekletmez', () => {
    const src = readFileSync(new URL('../src/components/intro-screen.tsx', import.meta.url), 'utf8');
    assert.match(src, /whenOpeningOver\(/, 'açılış bitince karar verir');
    assert.match(src, /GRACE_MS = \d{3,4};/);
    assert.match(src, /Image\.prefetch\(/, 'görsel önceden indirilir');
    assert.match(src, /\{left\} Atla/);
    const layout = readFileSync(new URL('../src/app/_layout.tsx', import.meta.url), 'utf8');
    assert.match(layout, /\{loggedIn && <IntroScreenHost \/>\}/);
  });
});
