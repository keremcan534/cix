// The room's music bar (owners, 15 Dec 2026): it floats over the room instead of pushing the mics down, a finger drags
// it (kept inside the screen and above the room's controls), it shrinks to a pill and back, and it can keep the music
// playing in the background. Its place, size and the background choice stay on this phone.
import { register } from 'node:module';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

register('./api-stub-hooks.mjs', import.meta.url);

const { MUSIC_BAR_DEFAULT, barArea, clampBar, loadMusicBar, musicBarNow, parseMusicBar, setMusicBar } = await import('@/lib/music-bar');
const src = (p: string) => readFileSync(resolve(import.meta.dirname, '..', p), 'utf8');

describe('müzik çubuğu', () => {
  test('saklanan tercih: bozuk olan varsayılana döner, alan alan', () => {
    assert.deepEqual(parseMusicBar(null), MUSIC_BAR_DEFAULT);
    assert.deepEqual(parseMusicBar('x'), MUSIC_BAR_DEFAULT);
    assert.deepEqual(parseMusicBar({ mini: true, background: 'evet', at: { x: 10, y: 'a' } }), { mini: true, background: false, at: null });
    assert.deepEqual(parseMusicBar({ mini: false, background: true, at: { x: 12, y: 300 } }), { mini: false, background: true, at: { x: 12, y: 300 } });
    assert.equal(MUSIC_BAR_DEFAULT.background, false, 'arka planda çalma varsayılan kapalı');
  });

  test('sürükleme ekranın içinde ve odanın düğmelerinin üstünde kalır', () => {
    // 375 px phone, 44 px safe top, controls start at 740: a 359 × 44 bar.
    const a = barArea(375, 44, 740, 359, 44);
    assert.deepEqual(a, { left: 8, right: 8, top: 48, bottom: 692 });
    assert.deepEqual(clampBar({ x: -50, y: 0 }, a), { x: 8, y: 48 });
    assert.deepEqual(clampBar({ x: 400, y: 900 }, a), { x: 8, y: 692 });
    // The pill moves sideways too.
    const p = barArea(375, 44, 740, 120, 40);
    assert.deepEqual(clampBar({ x: 300, y: 400 }, p), { x: 247, y: 400 });
    // A room too short for it keeps it at the top.
    assert.deepEqual(barArea(375, 44, 60, 120, 40).bottom, 48);
  });

  test('tercih telefonda kalır; okuma gelmeden yapılan değişiklik ezilmez', async () => {
    const store = (globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ?? new Map<string, string>();
    (globalThis as { __asyncStore?: Map<string, string> }).__asyncStore = store;
    store.set('similarclub:musicBar:v1', JSON.stringify({ mini: true, background: true, at: { x: 20, y: 200 } }));
    loadMusicBar();
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(musicBarNow(), { mini: true, background: true, at: { x: 20, y: 200 } });
    setMusicBar({ mini: false });
    assert.deepEqual(JSON.parse(store.get('similarclub:musicBar:v1')!), { mini: false, background: true, at: { x: 20, y: 200 } });
  });

  test('oda: çubuk akışta değil, üstte yüzer; çalar arka plan seçeneğini alır', () => {
    const room = src('src/components/room/live-room.tsx');
    assert.doesNotMatch(room, /<MusicBar\b/, 'eski çubuk koltukları aşağı itiyordu');
    assert.match(room, /<FloatingMusicBar\b/);
    assert.match(room, /useRoomMusicPlayer\([^)]*musicBar\.background\)/);
    const float = src('src/components/room/music-float.tsx');
    assert.match(float, /position: 'absolute'/);
    assert.match(float, /Müzik çubuğunu küçült/);
    assert.match(float, /Müzik çubuğunu büyüt/);
    assert.match(float, /Arka planda da çalsın/);
    const player = src('src/components/room/room-music.tsx');
    assert.match(player, /front \|\| background/, 'arka planda yalnız seçenek açıkken çalar');
    // The audio mode is never set again under a room (it would take the voices out of call mode).
    assert.doesNotMatch(player, /shouldPlayInBackground: true/);
  });

  // Owners, 27 Dec 2026: "şarkının adını kısalt gerekirse, çalan kişiyi gösterelim".
  test('yer yetmeyince şarkının adı kısalır, çalan kişinin adı görünür kalır', () => {
    const float = src('src/components/room/music-float.tsx');
    // The two are apart: in one line of text the end, the person's name, was what got cut.
    assert.doesNotMatch(float, /track\.title\} · /);
    assert.match(float, /<Text style=\{\[s\.title, s\.song\]\} numberOfLines=\{1\}>\s*🎵 \{title\}/);
    assert.match(float, /<Text style=\{\[s\.title, s\.by\]\} numberOfLines=\{1\}>\s*\{` · \$\{by\}`\}/);
    assert.match(float, /song: \{ flexShrink: 1 \}/);
    assert.match(float, /by: \{ flexShrink: 0, maxWidth: '70%' \}/, 'çok uzun ad şarkıya da yer bırakır');
  });
});
