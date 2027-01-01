/// <reference types="node" />
// Room chat @mentions (lib/room-mention): "@" offers the room's people, a pick writes "@Name ", a line naming me stands out.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { checkText } from '@/lib/contact-filter';
import { formerNames, noteName } from '@/lib/former-names';
import { insertMention, mentionedIds, mentionPicks, mentionQuery, mentionRuns, mentions, renameMentions, SEEN_NAMES_MAX, seenName, stripMentions } from '@/lib/room-mention';

describe('@bahset', () => {
  test('odadan çıkmış birine "@İsim hoşgeldiniz" bahsetmedir, hesap sanılmaz (21 Aralık, GARİPP)', () => {
    const inRoom = ['Ayperi', 'Ben'];
    assert.equal(checkText(stripMentions('@GARİPP hoşgeldiniz', inRoom)).ok, false, 'listede yoksa yine reddedilir');
    const seen = seenName(seenName([], 'GARİPP'), 'GARİPP');
    assert.deepEqual(seen, ['GARİPP'], 'aynı isim bir kez');
    assert.equal(checkText(stripMentions('@GARİPP hoşgeldiniz', [...inRoom, ...seen])).ok, true);
    assert.equal(checkText(stripMentions('@garipp.insta hoşgeldiniz', [...inRoom, ...seen])).ok, false, 'isme ek yapılmış hesap yine reddedilir');
    assert.equal(seenName(seen, '  '), seen, 'boş isim eklenmez');
    let many: string[] = [];
    for (let i = 0; i < SEEN_NAMES_MAX + 5; i++) many = seenName(many, `Kişi ${i}`);
    assert.deepEqual([many.length, many[0]], [SEEN_NAMES_MAX, 'Kişi 5'], 'en eskiler düşer');
  });

  test('yazılan "@…" bulunur; e-posta gibi bitişik "@" sayılmaz', () => {
    assert.equal(mentionQuery('@'), '');
    assert.equal(mentionQuery('selam @Ay'), 'Ay');
    assert.equal(mentionQuery('selam @Ayşe '), null);
    assert.equal(mentionQuery('selam'), null);
    assert.equal(mentionQuery('ali@ver'), null);
  });

  test('seçilen kişi satırın sonuna yazılır', () => {
    assert.equal(insertMention('selam @Ay', 'Ayşe Nur'), 'selam @Ayşe Nur ');
    assert.equal(insertMention('@', 'Can'), '@Can ');
    assert.equal(insertMention('', 'Can'), '@Can ');
    assert.equal(insertMention('selam  ', 'Can'), 'selam @Can ');
  });

  test('önce adı yazılanla başlayanlar, sonra içerenler', () => {
    const people = [{ name: 'Mehmet' }, { name: 'Ahmet' }, { name: 'Melis' }, { name: 'İlker' }];
    assert.deepEqual(mentionPicks(people, 'me').map((p) => p.name), ['Mehmet', 'Melis', 'Ahmet']);
    assert.deepEqual(mentionPicks(people, 'il').map((p) => p.name), ['İlker']);
    assert.equal(mentionPicks(people, '', 2).length, 2);
  });

  // 60 of 512 family and agency members (27 Dec 2026) wrote their name in styled letters: "ec" offered nobody.
  test('süslü harfle yazılmış ad, düz harfle aranınca da çıkar', () => {
    const people = ['✨𝓔𝓬𝓮✨', 'ᴇᴄᴇᴍ', 'Ⓢⓔⓒⓔⓝ', '꧁ŞULE꧂', 'Çağla', 'أحمد'].map((name) => ({ name }));
    const found = (q: string) => mentionPicks(people, q).map((p) => p.name);
    assert.deepEqual(found('ec'), ['✨𝓔𝓬𝓮✨', 'ᴇᴄᴇᴍ', 'Ⓢⓔⓒⓔⓝ']);
    assert.deepEqual(found('Sule'), ['꧁ŞULE꧂']);
    assert.deepEqual(found('cag'), ['Çağla']);
    assert.deepEqual(found('أح'), ['أحمد'], 'kendi harfiyle');
    assert.deepEqual(found('✨'), ['✨𝓔𝓬𝓮✨'], 'yalnız simge herkesi getirmez');
  });

  // 1 Jan 2027: in a family of 66 whose names all end in "⤤🅰️⤣", "a" left 60 of them; the list looked as if it didn't filter.
  test('addaki 🅰 etiketi harf sayılmaz; tek harf yalnız adı (ya da bir sözü) o harfle başlayanları bırakır', () => {
    const people = ['Melek⤤🅰️⤣', 'Defne⤤🅰️⤣', 'Ayperi⤤🅰️⤣', 'Eda Arya⤤🅰️⤣', '✘Alin⤤🅰️⤣╋━', 'Berra⤤🅰️⤣'].map((name) => ({ name }));
    const found = (q: string) => mentionPicks(people, q, 30).map((p) => p.name);
    assert.deepEqual(found('a'), ['Ayperi⤤🅰️⤣', '✘Alin⤤🅰️⤣╋━', 'Eda Arya⤤🅰️⤣']);
    assert.deepEqual(found('ay'), ['Ayperi⤤🅰️⤣']);
    assert.deepEqual(found('m'), ['Melek⤤🅰️⤣']);
    assert.deepEqual(found('er'), ['Ayperi⤤🅰️⤣', 'Berra⤤🅰️⤣'], 'iki harften sonra adın içinde de aranır');
    assert.deepEqual(found('l'), ['Melek⤤🅰️⤣', '✘Alin⤤🅰️⤣╋━'], 'o harfle başlayan yoksa içinde geçenler');
    assert.deepEqual(found('z'), []);
    assert.deepEqual(mentionPicks([{ name: '🅰🆈🅾' }, { name: 'Can' }], 'a').map((p) => p.name), ['🅰🆈🅾'], 'harf harf yazılmış ad etiket değildir');
  });

  test('süsle başlayan ve benzer harfle yazılmış adlar da ilk harfinden bulunur', () => {
    const people = ['♔ 𓄂𝔸𝕊𝕃𝔸ℕ࿐ ♔', '✮⃝⋆⃝ Masal🦅', 'ᎪᏃᏒᎪ⤤🅰️⤣', '₭ÜⱤ₮₭łⱫł', '☾☆ρıяℓαитα'].map((name) => ({ name }));
    const found = (q: string) => mentionPicks(people, q).map((p) => p.name);
    assert.deepEqual(found('a'), ['♔ 𓄂𝔸𝕊𝕃𝔸ℕ࿐ ♔', 'ᎪᏃᏒᎪ⤤🅰️⤣']);
    assert.deepEqual(found('azra'), ['ᎪᏃᏒᎪ⤤🅰️⤣']);
    assert.deepEqual(found('kürt'), ['₭ÜⱤ₮₭łⱫł']);
    assert.deepEqual(found('pir'), ['☾☆ρıяℓαитα']);
    assert.deepEqual(found('mas'), ['✮⃝⋆⃝ Masal🦅']);
  });

  test('harf yazıldıkça şerit başa döner (aile, ajans ve oda sohbeti)', () => {
    for (const f of ['mention-picks.tsx', 'room/chat-draft.tsx']) {
      const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'components', f), 'utf8');
      assert.match(src, /scrollTo\(\{ x: 0, animated: false \}\)/, f);
    }
  });

  test('grup sohbeti: kimler etiketlenir (listeden seçilen, elle yazılan)', () => {
    const p = (id: string, name: string) => ({ id, name });
    const people = [p('u1', 'Ayşe'), p('u2', 'Ayşegül'), p('u3', 'Can⚡'), p('u4', 'Can⚡'), p('u5', 'Ayşe Yılmaz')];
    assert.deepEqual(mentionedIds('@Ayşegül bakar mısın', [], people), ['u2'], 'Ayşe değil');
    assert.deepEqual(mentionedIds('@ayşe yılmaz ve @Ayşe', [], people).sort(), ['u1', 'u5'], 'elle, küçük harfle');
    assert.deepEqual(mentionedIds('@Can⚡ gel', [p('u4', 'Can⚡')], people), ['u4'], 'aynı adlı iki kişiden seçilen');
    assert.deepEqual(mentionedIds('gel', [p('u4', 'Can⚡')], people), [], 'silinen etiket gitmez');
    assert.deepEqual(mentionedIds('@Can⚡gel @Can⚡', [p('u3', 'Can⚡'), p('u3', 'Can⚡')], people), ['u3'], 'bir kez');
    const many = Array.from({ length: 12 }, (_, i) => p(`k${i}`, `Kişi${i}x`));
    assert.equal(mentionedIds(many.map((x) => `@${x.name}`).join(' '), [], many).length, 10, 'sunucu 10 kişi alır');
  });

  test('beni anan satır: ad tam yazılmalı', () => {
    assert.equal(mentions('@Ayşe Nur geldin mi', 'Ayşe Nur'), true);
    assert.equal(mentions('hey @ayşe nur!', 'Ayşe Nur'), true);
    assert.equal(mentions('@Ayşe Nurcan selam', 'Ayşe Nur'), false);
    assert.equal(mentions('Ayşe Nur selam', 'Ayşe Nur'), false);
    assert.equal(mentions('@', ''), false);
  });

  test('odadaki birinden bahsetmek iletişim filtresine takılmaz; dışarıdan bir @hesap takılır', () => {
    const room = ['Ayşe', 'Ayşe Yılmaz', 'Kral (Ali)', 'Deniz'];
    const ok = (t: string) => checkText(stripMentions(t, room)).ok;
    assert.equal(checkText('@Ayşe selam').ok, false, 'filtre tek başına @isim görünce reddeder');
    assert.equal(ok('@Ayşe selam'), true);
    assert.equal(ok('selam @ayşe nasılsın'), true, 'büyük küçük harf');
    assert.equal(ok('@Ayşe Yılmaz hoş geldin'), true, 'boşluklu ad bütün olarak');
    assert.equal(ok('@Kral (Ali) ve @Deniz gelin'), true, 'özel işaretli ad, iki bahsetme');
    assert.equal(stripMentions('@Ayşe Yılmaz hey', room), 'Ayşe Yılmaz hey');
    assert.equal(ok('@ayse.insta takip et'), false, 'odada olmayan bir @hesap');
    assert.equal(ok('@Ayşeinsta'), false, 'adın devamı başka bir hesap');
    assert.equal(ok('@Ayşe beni 0532 123 45 67 ara'), false, 'bahsetme telefonu geçirmez');
  });
});

describe('@bahset: satırda adlar renkli', () => {
  const names = ['Ayşe', 'Ayşe Yılmaz', 'Mert'];
  test('odadaki birinin adı ayrı parça olur, en uzun ad önce', () => {
    assert.deepEqual(mentionRuns('@Ayşe Yılmaz selam @mert nasılsın', names), [
      { text: '@Ayşe Yılmaz', name: 'Ayşe Yılmaz' },
      { text: ' selam ' },
      { text: '@mert', name: 'Mert' },
      { text: ' nasılsın' },
    ]);
  });
  test('adın devamı varsa ya da kimse değilse düz yazı kalır', () => {
    assert.deepEqual(mentionRuns('@Mertcan ve @kimse', names), [{ text: '@Mertcan ve @kimse' }]);
    assert.deepEqual(mentionRuns('selam', names), [{ text: 'selam' }]);
    assert.deepEqual(mentionRuns('@Ayşe', []), [{ text: '@Ayşe' }]);
  });
  test('kalabalık oda: "@" yazmayan satır ad listesine hiç bakmaz; adlar bir liste için bir kez sıralanır', () => {
    // A busy room redraws its chat lines when someone comes or goes: each line used to build and sort every name.
    let reads = 0;
    const room = new Proxy([...names, ...Array.from({ length: 200 }, (_, i) => `Kişi ${i}`)], {
      get(t, k, r) {
        if (k === 'map') reads += 1;
        return Reflect.get(t, k, r);
      },
    });
    for (let i = 0; i < 60; i++) assert.deepEqual(mentionRuns(`selam herkese ${i}`, room), [{ text: `selam herkese ${i}` }]);
    assert.equal(reads, 0, '"@" olmayan satır');
    for (let i = 0; i < 60; i++) assert.equal(mentionRuns(`@mert bak ${i}`, room)[0].name, 'Mert');
    assert.equal(reads, 1, 'aynı ad listesi bir kez okunur');
    // A new list (someone came in) is read again: its new name is coloured.
    assert.deepEqual(mentionRuns('@Kişi 7 selam', [...room, 'Yeni']).map((r) => r.name ?? null), ['Kişi 7', null]);
  });
});

describe('@bahset: adını değiştiren kişi', () => {
  test('eski adla yazılan etiket yeni adı gösterir', () => {
    noteName('a', 'Üye');
    noteName('a', '✦⃝Deniz');
    noteName('a', '✦⃝Denizz');
    noteName('b', 'Can');
    const former = formerNames(['a', 'b'], ['✦⃝Denizz', 'Can']);
    assert.deepEqual(former, [['✦⃝Deniz', '✦⃝Denizz']], 'okunmamış ad sayılmaz');
    assert.equal(renameMentions('@✦⃝Deniz ne yazdı', former), '@✦⃝Denizz ne yazdı');
    assert.equal(renameMentions('@✦⃝Denizz ne yazdı', former), '@✦⃝Denizz ne yazdı', 'yeni ad aynı kalır');
    assert.equal(renameMentions('✦⃝Deniz ve @Can', former), '✦⃝Deniz ve @Can', 'yalnız etiket değişir');
    assert.equal(checkText(stripMentions(renameMentions('@✦⃝Deniz selam', former), ['✦⃝Denizz'])).ok, true);
  });

  test('eski adı şimdi başkası taşıyorsa etiket ona kalır; eski ada dönünce değişmez', () => {
    noteName('c', 'Ece');
    noteName('c', 'Ela');
    assert.deepEqual(formerNames(['c'], ['Ela', 'ece']), []);
    noteName('c', 'Ece');
    assert.deepEqual(formerNames(['c'], ['Ece']), [['Ela', 'Ece']]);
  });
});

describe('Süslü adlar (21 Aralık)', () => {
  test('sembolle biten ad, arkasına boşluksuz yazılsa da bahsettir; harfle biten ad başka adın başı sayılmaz', () => {
    const name = 'Kontes⤤🅰⤣';
    assert.equal(stripMentions(`@${name}tesekkürler bebeğim`, [name]), `${name}tesekkürler bebeğim`);
    assert.equal(stripMentions(`@${name} teşekkürler`, [name]), `${name} teşekkürler`);
    assert.equal(stripMentions('@Ayşegül selam', ['Ayşe']), '@Ayşegül selam');
  });
});
