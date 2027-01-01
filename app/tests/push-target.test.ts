// A tapped push notification opens the right screen (lib/push-target): the chat for a message, the person for a
// gift or a follow, Aile for family news; a ringing call only opens the app (its incoming call card answers it).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { pushTarget } from '@/lib/push-target';

describe('Bildirime dokununca açılan ekran', () => {
  test('mesaj, hediye, takip, aile, para çekme, arama', () => {
    assert.equal(pushTarget({ type: 'message', from: 'abc' }), '/sohbet/abc');
    assert.equal(pushTarget({ type: 'message' }), '/(tabs)/mesajlar');
    assert.equal(pushTarget({ type: 'gift', from: 'u9' }), '/kullanici/u9');
    assert.equal(pushTarget({ type: 'follow', from: 'u9' }), '/kullanici/u9');
    assert.equal(pushTarget({ type: 'family_request', family: '4' }), '/aile');
    assert.equal(pushTarget({ type: 'family_invite', family: '4' }), '/aile');
    assert.equal(pushTarget({ type: 'agency_chat', agency: 'a1' }), '/ajans/sohbet?id=a1', 'ajans sohbetinde bahsedildin');
    assert.equal(pushTarget({ type: 'agency_chat' }), '/ajans/sohbet');
    assert.equal(pushTarget({ type: 'withdrawal', id: '1' }), '/cuzdan');
    assert.equal(pushTarget({ type: 'support', ticket: '12' }), '/destek?tab=talepler', 'destek yanıtı: Taleplerim');
    assert.equal(pushTarget({ type: 'call', from: 'u2', call: '7' }), null, 'çalan arama: uygulama açılır, kart cevaplar');
    assert.equal(pushTarget({ type: 'call', call: '7', missed: 'true' }), '/bildirimler');
    assert.equal(pushTarget({ type: 'moment', id: '3' }), '/bildirimler');
    assert.equal(pushTarget(undefined), '/bildirimler');
  });

  test('Firebase gönderen kişiyi sender olarak taşır', () => {
    assert.equal(pushTarget({ type: 'message', sender: 'abc' }), '/sohbet/abc');
    assert.equal(pushTarget({ type: 'gift', sender: 'u9' }), '/kullanici/u9');
    assert.equal(pushTarget({ type: 'visit', sender: 'u4' }), '/kullanici/u4');
  });

  test('ayrılma talebi: ajans sahibini Talepler sekmesine götürür, yayıncıyı eskisi gibi bildirimlere', () => {
    assert.equal(pushTarget({ type: 'agency_leave', agency: 'a 1' }), '/ajans/ofis?id=a%201&hub=1&sekme=talepler');
    assert.equal(pushTarget({ type: 'agency_leave' }), '/bildirimler');
  });

  test('profil ziyareti: abonelikle bakan kişi, abonelik yoksa bulanık ziyaretçi listesi', () => {
    assert.equal(pushTarget({ type: 'visit', from: 'u4' }), '/kullanici/u4');
    assert.equal(pushTarget({ type: 'visit' }), '/(tabs)/profil?ziyaretciler=1');
  });
});
