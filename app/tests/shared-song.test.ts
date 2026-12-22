/// <reference types="node" />
// "Paylaş › Similar Club" (iPhone): a shared song goes into Kütüphanem (lib/shared-song-core, lib/shared-song).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { describe, test } from 'node:test';

register('./api-stub-hooks.mjs', import.meta.url);
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';
const { audioType } = await import('@/lib/live/music');
const { onLibraryAdded, onSharedSongs, songDone, songOpened, takeSharedSongs } = await import('@/lib/shared-song');
const { isInboxCopy, sharedReport, sharedSongOf, songToTake } = await import('@/lib/shared-song-core');

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const BOX = 'file:///private/var/mobile/Containers/Data/Application/AB-12/Documents/Inbox/';

describe('paylaşılan dosyanın adresi', () => {
  test('dosyanın adı okunur: boşluk ve Türkçe harfler, iPhone’un ayrı yazdığı işaretler', () => {
    assert.deepEqual(sharedSongOf(`${BOX}Sezen%20Aksu%20-%20G%C3%BCl%C3%BCmse.mp3`), { uri: `${BOX}Sezen%20Aksu%20-%20G%C3%BCl%C3%BCmse.mp3`, name: 'Sezen Aksu - Gülümse.mp3' });
    assert.equal(sharedSongOf(BOX + encodeURIComponent('Şarkı.m4a'.normalize('NFD')))?.name, 'Şarkı.m4a'.normalize('NFC'));
    assert.equal(sharedSongOf(`${BOX}%25100%20a%C5%9Fk.mp3`)?.name, '%100 aşk.mp3');
    assert.equal(sharedSongOf(`${BOX}yarım%.mp3`)?.name, 'yarım%.mp3', 'bozuk % olduğu gibi kalır');
  });
  test('bağlantı dosya değildir', () => {
    for (const p of ['similarclub://k/KOD', 'similarclub://oda-balon/1', 'https://similarclub.online/tr', '/oda/1', '', BOX]) assert.equal(sharedSongOf(p), null, p);
  });
  test('yalnız iPhone’un bize yaptığı kopya silinir', () => {
    assert.ok(isInboxCopy(`${BOX}a.mp3`));
    assert.ok(isInboxCopy('file:///private/var/mobile/Containers/Data/Application/AB/tmp/com.similarclub.app-Inbox/a.mp3'));
    assert.ok(!isInboxCopy('file:///private/var/mobile/Library/Mobile%20Documents/Muzik/a.mp3'));
  });
});

describe('bekleyen şarkılar', () => {
  test('uygulamayı açan adres iki kez gelse de bir kez eklenir; aynı şarkı sonra yeniden paylaşılabilir', () => {
    const u = `${BOX}a.mp3`;
    assert.ok(songToTake(u, true, new Set(), new Set()));
    assert.equal(songToTake(u, false, new Set([u]), new Set([u])), null, 'eklenirken gelen ikinci haber');
    assert.equal(songToTake(u, true, new Set([u]), new Set()), null, 'ilk adresin sonradan yeniden okunması');
    assert.ok(songToTake(u, false, new Set([u]), new Set()), 'yeniden paylaşma');
  });
  test('giriş yapılana kadar bekler; dinleyen haber alır; dosya için ekran açılmaz', () => {
    const a = `${BOX}b.mp3`;
    let heard = 0;
    assert.equal(songOpened(a, true), true);
    const off = onSharedSongs(() => heard++);
    assert.equal(songOpened(a, false), true, 'aynı dosya yeniden sayılmaz ama bağlantı gibi de açılmaz');
    assert.equal(heard, 0);
    assert.equal(songOpened(`${BOX}c.mp3`, false), true);
    assert.equal(heard, 1);
    const songs = takeSharedSongs();
    assert.deepEqual(songs.map((s) => s.name), ['b.mp3', 'c.mp3']);
    assert.deepEqual(takeSharedSongs(), []);
    songs.forEach(songDone);
    songOpened(a, false);
    assert.equal(takeSharedSongs().length, 1);
    assert.equal(songOpened('similarclub://k/KOD', false), false);
    off();
    onLibraryAdded(() => {})();
  });
});

describe('sonuç yazısı', () => {
  test('eklenen, eklenmeyen ve karışık', () => {
    const one = sharedReport(['Sezen Aksu - Gülümse.mp3'], []);
    assert.equal(one.title, 'Kütüphanene eklendi');
    assert.match(one.text, /^Sezen Aksu - Gülümse\n\nOdada /);
    assert.deepEqual(sharedReport([], [{ name: 'kayıt', reason: 'Bu dosya türü çalınamıyor' }]), { title: 'Şarkı eklenmedi', text: 'kayıt: Bu dosya türü çalınamıyor' });
    const mix = sharedReport(['a.mp3', 'b.mp3'], [{ name: 'c', reason: 'Zaten kütüphanende' }]);
    assert.equal(mix.title, '2 şarkı kütüphanene eklendi');
    assert.match(mix.text, /c: Zaten kütüphanende/);
  });
});

describe('bağlantılar', () => {
  test('iPhone’a açtığını söylediği her tür kütüphaneye girebilir; dosyanın kopyasını alır', () => {
    const plist = (JSON.parse(read('app.json')) as { expo: { ios: { infoPlist: Record<string, unknown> } } }).expo.ios.infoPlist;
    // App Store refuses a build that names document types without saying this.
    assert.equal(plist.LSSupportsOpeningDocumentsInPlace, false);
    const [d] = plist.CFBundleDocumentTypes as { LSHandlerRank: string; LSItemContentTypes: string[] }[];
    assert.equal(d.LSHandlerRank, 'Alternate');
    const EXT: Record<string, string> = { 'public.mp3': 'mp3', 'public.mpeg-4-audio': 'm4a', 'com.apple.m4a-audio': 'm4a', 'public.aac-audio': 'aac', 'com.microsoft.waveform-audio': 'wav', 'org.xiph.flac': 'flac' };
    for (const u of d.LSItemContentTypes) assert.ok(audioType(`a.${EXT[u]}`), u);
  });
  test('adres ekran açmadan alınır, girişten sonra eklenir; odanın sesine dokunulmaz', () => {
    const intent = read('src/app/+native-intent.tsx');
    assert.match(intent, /if \(songOpened\(path, initial\)\) return initial \? '\/' : '';/);
    assert.ok(intent.indexOf('songOpened(') < intent.indexOf('return guardExternalLink'), 'bağlantı denetiminden önce');
    assert.match(read('src/app/_layout.tsx'), /\{loggedIn && liveMode\(\) && <SharedSongs \/>\}/);
    for (const f of ['src/components/shared-songs.tsx', 'src/lib/shared-song.ts', 'src/lib/shared-song-core.ts']) {
      for (const bad of ['expo-audio', 'audio-mode', 'createAudioPlayer', 'setAudioModeAsync', 'livekit', 'roomMusicAction']) assert.ok(!read(f).includes(bad), `${f}: ${bad}`);
    }
  });
});
