/// <reference types="node" />
// Coins Bank ödeme bilgileri (lib/pay-info, components/pay-card): the app checks the WhatsApp number and IBANs as the
// server does (server/api/pay-info-rules.mjs), builds the wa.me link, reads a card defensively and shows a buyer the
// holder's name, the bank, the IBAN and the copy button. Made-up numbers and IBANs only.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import * as app from '@/lib/pay-info';
import { mergeThread, type ServerDm } from '@/lib/dm-thread';
import * as server from '../../server/api/pay-info-rules.mjs';

/** A made-up Turkish IBAN with good check digits. */
function trIban(bankCode: string, account: string) {
  const bban = `${bankCode}0${account.padStart(16, '0')}`;
  let rest = 0;
  for (const d of `${bban}292700`) rest = (rest * 10 + Number(d)) % 97;
  return `TR${String(98 - rest).padStart(2, '0')}${bban}`;
}
const IBAN = trIban('00062', '7');

describe('Kurallar sunucuyla aynı', () => {
  const ibans = [IBAN, trIban('00999', '1'), 'TR330006100519786457841326', 'DE89370400440532013000', 'TR12', '1234', '', IBAN.slice(0, -1) + '0', 'tr33 0006 1005 1978 6457 8413 26', 'XX12345678901234567'];
  const phones = ['0555 000 00 00', '5550000000', '+90 555 000 00 00', '905550000000', '0049 1512 0000000', '12', '+90 155 000 00 00', 'abc'];
  const holders = ['Deneme Kişi', '', 'Ali 123', 'Ç', "O'Neil Deneme", 'x'.repeat(61)];
  test('IBAN, banka, biçim', () => {
    for (const v of ibans) {
      assert.equal(app.ibanError(v), server.ibanError(v), v);
      assert.equal(app.bankOfIban(v), server.bankOfIban(v), v);
      assert.equal(app.formatIban(v), server.formatIban(v), v);
    }
  });
  test('WhatsApp ve Ad Soyad', () => {
    for (const v of phones) assert.equal(app.normalizeWhatsapp(v), server.normalizeWhatsapp(v), v);
    for (const v of holders) assert.equal(app.holderError(v), server.holderError(v), v);
    assert.equal(app.IBAN_MAX, server.IBAN_MAX);
  });
});

describe('IBAN doğrulama', () => {
  test('mod 97 ve uzunluk', () => {
    assert.equal(app.ibanError(IBAN), null);
    assert.equal(app.ibanError(app.formatIban(IBAN).toLowerCase()), null);
    assert.match(app.ibanError(IBAN.slice(0, -1) + (IBAN.endsWith('7') ? '8' : '7'))!, /geçerli değil/);
    assert.match(app.ibanError('TR12')!, /26 karakter/);
    assert.equal(app.bankOfIban(IBAN), 'Garanti BBVA');
  });
});

describe('wa.me bağlantısı', () => {
  test('numara rakamlarıyla, + olmadan', () => {
    assert.equal(app.waLink('+905550000000'), 'https://wa.me/905550000000');
    assert.equal(app.formatPhone('+905550000000'), '+90 555 000 00 00');
  });
});

describe('Kart', () => {
  test('ödeme kartı: Ad Soyad, banka, dörtlü IBAN, not; kopyala boşluksuz IBAN', () => {
    const card = app.parsePayCard({ kind: 'iban', holder: 'Deneme Kişi', iban: IBAN, bank: 'Garanti BBVA', note: 'Açıklamaya ID yaz' })!;
    const v = app.payCardView(card);
    assert.equal(v.title, 'Ödeme bilgileri');
    assert.deepEqual(v.rows, [
      { label: 'Ad Soyad', value: 'Deneme Kişi' },
      { label: 'Banka', value: 'Garanti BBVA' },
      { label: 'IBAN', value: app.formatIban(IBAN) },
      { label: 'Not', value: 'Açıklamaya ID yaz' },
    ]);
    assert.deepEqual(v.actions, [{ key: 'copy_iban', label: "IBAN'ı kopyala", value: IBAN }]);
  });
  test('WhatsApp kartı: yaz ve kopyala', () => {
    const v = app.payCardView(app.parsePayCard({ kind: 'whatsapp', phone: '+905550000000' })!);
    assert.deepEqual(v.rows, [{ label: 'Numara', value: '+90 555 000 00 00' }]);
    assert.deepEqual(
      v.actions.map((a) => [a.key, a.value]),
      [
        ['whatsapp', 'https://wa.me/905550000000'],
        ['copy_phone', '+905550000000'],
      ],
    );
  });
  test('bozuk kart: yok sayılır (yazı görünür)', () => {
    for (const bad of [null, 'x', { kind: 'iban', holder: '', iban: IBAN }, { kind: 'iban', holder: 'A B', iban: 'TR00' }, { kind: 'whatsapp', phone: '12' }, { kind: 'other' }]) assert.equal(app.parsePayCard(bad), null);
  });
  test('sunucunun yedek yazısı kartın her bilgisini taşır (eski sürüm)', () => {
    const card = { kind: 'iban' as const, holder: 'Deneme Kişi', iban: IBAN, bank: 'Garanti BBVA', note: '' };
    const text = server.cardText(card);
    for (const r of app.payCardView(card).rows) assert.ok(text.includes(r.value), r.label);
    assert.match(server.cardText({ kind: 'whatsapp', phone: '+905550000000' }), /wa\.me\/905550000000/);
  });
  test('sohbete kartla gelir; geri alınınca kart kalkar', () => {
    const d: ServerDm = { id: 5, from: 'bank', to: 'me', text: 'Ödeme bilgileri…', createdAt: '2026-12-14T10:00:00.000Z', card: { kind: 'iban', holder: 'Deneme Kişi', iban: IBAN, bank: '', note: '' } };
    const r = mergeThread([], [d], { peer: 'bank', after: 0 });
    assert.equal(r.messages[0].card?.kind, 'iban');
    const gone = mergeThread(r.messages, [{ ...d, text: 'Bu mesaj geri alındı', card: undefined, retracted: 'unsent' }], { peer: 'bank', after: 5 });
    assert.equal(gone.messages[0].card, undefined);
    assert.equal(gone.messages[0].retracted, 'unsent');
  });
});

describe('Gönderme seçenekleri', () => {
  test('bilgi yoksa önce ekle; birden çok IBAN ayrı ayrı', () => {
    assert.deepEqual(app.sendChoices(null).map((c) => c.kind), ['setup']);
    assert.deepEqual(app.sendChoices({ whatsapp: null, ibans: [], updatedAt: null })[0].label, 'Önce ödeme bilgilerini ekle');
    const two = app.sendChoices({
      whatsapp: '+905550000000',
      ibans: [
        { id: 'a', holder: 'Deneme Kişi', iban: IBAN, bank: 'Garanti BBVA', note: '' },
        { id: 'b', holder: 'Deneme Kişi', iban: trIban('00999', '1'), bank: '', note: '' },
      ],
      updatedAt: null,
    });
    assert.deepEqual(two.map((c) => [c.kind, c.iban ?? null]), [
      ['whatsapp', null],
      ['iban', 'a'],
      ['iban', 'b'],
    ]);
    assert.equal(two[0].label, 'WhatsApp numaramı gönder');
  });
  test('sohbetteki cüzdan düğmesi yalnız Coins Bank hesabında', () => {
    const src = readFileSync(resolve(import.meta.dirname, '../src/components/chat-thread.tsx'), 'utf8');
    assert.match(src, /real && coinsBank && !isBlocked && !missing && \(/);
    assert.match(src, /<PayCardView card=\{item\.card\} theirs \/>/);
  });
});
