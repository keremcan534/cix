// Asistanlık teklifi and çıkarma isteği in SimilarClub Sistem (lib/assistant-ask; owners, 24 Dec 2026): the buttons come
// only while the question waits, an answered one says what I said, and the notification opens that chat. Ben asks nothing.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { SYSTEM_CHAT, askOf, askStateText, systemLink, type AskState } from '@/lib/assistant-ask';
import { pushTarget } from '@/lib/push-target';

const offer = (state: unknown) => ({ category: 'agency_assistant', link: '/(tabs)/profil', data: { ask: 'offer', id: 7, agency: 'Ajans', state } });

describe('Asistanlık sorusu sohbette', () => {
  test('soru yalnız cevap beklerken düğmelidir', () => {
    assert.deepEqual(askOf(offer('pending')), { ask: 'offer', id: 7, agency: 'Ajans', state: 'pending' });
    assert.equal(askStateText(askOf(offer('pending'))!), null);
    const said = (s: AskState) => askStateText(askOf(offer(s))!);
    assert.deepEqual((['accepted', 'rejected', 'disputed', 'closed'] as const).map(said), ['Onayladın', 'Reddettin', 'İtiraz ettin, konu yönetimde', 'Artık geçerli değil']);
  });

  test('soru olmayan, bozuk ya da durumu bilinmeyen mesajda düğme yok', () => {
    for (const n of [offer(undefined), offer('x'), { category: 'bonus', data: offer('pending').data }, { category: 'agency_assistant' }, { category: 'agency_assistant', data: { ask: 'offer', id: '7', state: 'pending' } }]) assert.equal(askOf(n), null);
  });

  test('mesaj Ben sayfasına götürmez; öteki bağlantılar çalışır', () => {
    assert.equal(systemLink(offer('pending')), undefined);
    assert.equal(systemLink({ category: 'agency_assistant', link: '/ajans' }), '/ajans');
    assert.equal(systemLink({ category: 'vip', link: '/(tabs)/profil' }), '/(tabs)/profil');
    assert.equal(systemLink({ link: null }), undefined);
  });

  test('bildirime dokununca sohbet açılır; Ben sayfasında kart yok', () => {
    assert.equal(pushTarget({ type: 'assistant_removal' }), SYSTEM_CHAT);
    const ben = readFileSync(new URL('../src/app/(tabs)/profil.tsx', import.meta.url), 'utf8');
    assert.doesNotMatch(ben, /assistant-removal/);
  });
});
