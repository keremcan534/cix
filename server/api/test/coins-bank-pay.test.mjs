// Coins Bank ödeme bilgileri (owners, 14 Dec 2026; coins-bank-pay.mjs, migration 257): a bank saves its WhatsApp number
// and IBANs once and sends them into a chat as a card; older apps read the card's text. Made-up numbers and IBANs only.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { bankOfIban, cardText, formatIban, formatPhone, holderError, ibanError, normalizeWhatsapp, waLink } from '../pay-info-rules.mjs';

/** A made-up Turkish IBAN with good check digits: bank code + account digits. */
export function trIban(bankCode, account) {
  const bban = `${bankCode}0${account.padStart(16, '0')}`;
  const num = `${bban}2927` + '00'; // T=29, R=27, then 00
  let rest = 0;
  for (const d of num) rest = (rest * 10 + Number(d)) % 97;
  return `TR${String(98 - rest).padStart(2, '0')}${bban}`;
}
const IBAN_A = trIban('00062', '1');
const IBAN_B = trIban('00999', '2');
const PHONE = '+90 555 000 00 00';

describe('Kurallar (pay-info-rules.mjs)', () => {
  test('IBAN: biçim, uzunluk, mod 97; başka ülke de geçer', () => {
    assert.equal(ibanError(IBAN_A), null);
    assert.equal(ibanError(formatIban(IBAN_A).toLowerCase()), null);
    assert.equal(ibanError('TR330006100519786457841326'), null);
    assert.equal(ibanError('DE89370400440532013000'), null);
    assert.match(ibanError(IBAN_A.slice(0, -1) + (IBAN_A.endsWith('1') ? '2' : '1')), /geçerli değil/);
    assert.match(ibanError('TR12'), /26 karakter/);
    assert.match(ibanError('1234'), /iki harfle/);
    assert.match(ibanError(''), /IBAN yaz/);
  });
  test('banka adı koddan, IBAN dörtlü gruplar', () => {
    assert.equal(bankOfIban(IBAN_A), 'Garanti BBVA');
    assert.equal(bankOfIban(IBAN_B), '');
    assert.equal(formatIban('TR330006100519786457841326'), 'TR33 0006 1005 1978 6457 8413 26');
  });
  test('WhatsApp: +90 varsayılan, ülke koduyla diğerleri', () => {
    assert.equal(normalizeWhatsapp('0555 000 00 00'), '+905550000000');
    assert.equal(normalizeWhatsapp('5550000000'), '+905550000000');
    assert.equal(normalizeWhatsapp(PHONE), '+905550000000');
    assert.equal(normalizeWhatsapp('0049 1512 0000000'), '+4915120000000');
    assert.equal(normalizeWhatsapp('12'), null);
    assert.equal(formatPhone('+905550000000'), PHONE);
    assert.equal(waLink('+905550000000'), 'https://wa.me/905550000000');
  });
  test('Ad Soyad zorunlu, yalnız harf', () => {
    assert.equal(holderError('Deneme Kişi'), null);
    assert.match(holderError(''), /adını ve soyadını/);
    assert.match(holderError('Ali 123'), /harf/);
  });
});

const h = startApi({ AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);

async function bankAccount(name = 'Deneme Coins Bank') {
  const b = await signUp(name);
  await q("UPDATE users SET role = 'coins_bank' WHERE id = $1", [b.user.id]);
  return b;
}
const save = (s, body) => call('POST', '/api/coins-bank/pay', body, s);
const send = (s, body) => call('POST', '/api/coins-bank/send', { ref: rnd(6), ...body }, s);

describe('Ödeme bilgilerim', () => {
  test('yalnız Coins Bank kaydeder ve okur; doğrular; banka adını doldurur', async () => {
    const user = await signUp('Sıradan Kişi');
    for (const [m, p] of [['GET', '/api/coins-bank/pay'], ['POST', '/api/coins-bank/pay']]) {
      const [st] = await call(m, p, m === 'POST' ? { whatsapp: PHONE } : null, user.session);
      assert.equal(st, 403);
    }
    const b = await bankAccount();
    let [st, j] = await call('GET', '/api/coins-bank/pay', null, b.session);
    assert.equal(st, 200);
    assert.deepEqual([j.whatsapp, j.ibans], [null, []]);
    [st, j] = await save(b.session, { whatsapp: 'abc' });
    assert.equal(st, 400);
    assert.equal(j.field, 'whatsapp');
    [st, j] = await save(b.session, { ibans: [{ holder: '', iban: IBAN_A }] });
    assert.equal(st, 400);
    assert.match(j.error, /adını ve soyadını/);
    [st, j] = await save(b.session, { ibans: [{ holder: 'Deneme Kişi', iban: 'TR000006200000000000000001' }] });
    assert.equal(st, 400);
    assert.equal(j.field, 'iban');
    [st, j] = await save(b.session, { ibans: Array.from({ length: 6 }, (_, i) => ({ holder: 'Deneme Kişi', iban: trIban('00062', String(i + 1)) })) });
    assert.equal(st, 400);
    [st, j] = await save(b.session, {
      whatsapp: '0555 000 00 00',
      ibans: [
        { holder: '  Deneme   Kişi ', iban: formatIban(IBAN_A).toLowerCase(), note: 'Açıklamaya ID yaz' },
        { holder: 'Deneme Kişi', iban: IBAN_B, bank: 'Örnek Bank' },
      ],
    });
    assert.equal(st, 200, j.error);
    assert.equal(j.whatsapp, '+905550000000');
    assert.equal(j.ibans.length, 2);
    assert.deepEqual({ ...j.ibans[0], id: undefined }, { id: undefined, holder: 'Deneme Kişi', iban: IBAN_A, bank: 'Garanti BBVA', note: 'Açıklamaya ID yaz' });
    assert.equal(j.ibans[1].bank, 'Örnek Bank');
    assert.notEqual(j.ibans[0].id, j.ibans[1].id);
    // Ids stay when sent back; an empty number clears it.
    const ids = j.ibans.map((x) => x.id);
    [st, j] = await save(b.session, { whatsapp: '', ibans: j.ibans });
    assert.equal(st, 200);
    assert.equal(j.whatsapp, null);
    assert.deepEqual(j.ibans.map((x) => x.id), ids);
  });
});

describe('Sohbette gönderme', () => {
  test('kart + eski sürüm yazısı; anlık kopya; tekrar istek tek mesaj; yetki', async () => {
    const b = await bankAccount('Kart Bank');
    const buyer = await signUp('Kart Alıcı');
    // Nothing saved yet: told to add it first.
    let [st, j] = await send(b.session, { to: buyer.user.id, kind: 'whatsapp' });
    assert.equal(st, 409);
    assert.equal(j.code, 'no_pay_info');
    [st, j] = await save(b.session, { whatsapp: PHONE, ibans: [{ holder: 'Deneme Kişi', iban: IBAN_A, note: 'Açıklamaya ID yaz' }, { holder: 'Örnek Kişi', iban: IBAN_B }] });
    assert.equal(st, 200, j.error);
    const [first, second] = j.ibans;

    // A normal user can't send a card.
    [st] = await send(buyer.session, { to: b.user.id, kind: 'whatsapp' });
    assert.equal(st, 403);

    const ref = rnd(6);
    [st, j] = await send(b.session, { to: buyer.user.id, kind: 'whatsapp', ref });
    assert.equal(st, 200, j.error);
    assert.deepEqual(j.message.card, { kind: 'whatsapp', phone: '+905550000000' });
    assert.equal(j.message.text, cardText({ kind: 'whatsapp', phone: '+905550000000' }));
    assert.match(j.message.text, /wa\.me\/905550000000/);
    const [st2, again] = await send(b.session, { to: buyer.user.id, kind: 'whatsapp', ref });
    assert.equal(st2, 200);
    assert.equal(again.replay, true);
    assert.equal(again.message.id, j.message.id);

    // Two IBANs: which one must be said; the chosen one goes with its holder.
    [st, j] = await send(b.session, { to: buyer.user.id, kind: 'iban' });
    assert.equal(st, 409);
    assert.equal(j.code, 'iban_gone');
    [st, j] = await send(b.session, { to: buyer.user.id, kind: 'iban', iban: first.id });
    assert.equal(st, 200, j.error);
    const card = { kind: 'iban', holder: 'Deneme Kişi', iban: IBAN_A, bank: 'Garanti BBVA', note: 'Açıklamaya ID yaz' };
    assert.deepEqual(j.message.card, card);
    assert.match(j.message.text, /Ad Soyad: Deneme Kişi/);
    assert.ok(j.message.text.includes(formatIban(IBAN_A)));
    const ibanMsg = j.message.id;

    // The bank changes its details later: the card already sent stays as it was.
    [st] = await save(b.session, { whatsapp: PHONE, ibans: [second] });
    assert.equal(st, 200);
    const [, th] = await call('GET', `/api/messages?with=${b.user.id}`, null, buyer.session);
    const got = th.messages.find((m) => m.id === ibanMsg);
    assert.deepEqual(got.card, card);
    assert.equal(th.messages.filter((m) => m.card).length, 2);
    // A typed message carries no card.
    [st] = await call('POST', '/api/messages', { to: buyer.user.id, ref: rnd(6), text: 'Merhaba, hoş geldin' }, b.session);
    assert.equal(st, 200);
    const [, th2] = await call('GET', `/api/messages?with=${b.user.id}`, null, buyer.session);
    assert.ok(!('card' in th2.messages[0]));
    // A removed IBAN can't be sent by its old id.
    [st, j] = await send(b.session, { to: buyer.user.id, kind: 'iban', iban: first.id });
    assert.equal(st, 409);

    // Blocks stop it as they stop a message.
    await q('INSERT INTO blocks (blocker, blocked) VALUES ($1, $2)', [buyer.user.id, b.user.id]);
    [st] = await send(b.session, { to: buyer.user.id, kind: 'whatsapp' });
    assert.equal(st, 403);

    // A bank turned back into a normal account can't send any more.
    await q("UPDATE users SET role = 'user' WHERE id = $1", [b.user.id]);
    const other = await signUp('Başka Alıcı');
    [st] = await send(b.session, { to: other.user.id, kind: 'whatsapp' });
    assert.equal(st, 403);
  });

  test('taken back: the card goes with the text', async () => {
    const b = await bankAccount('Geri Bank');
    const buyer = await signUp('Geri Alıcı');
    await save(b.session, { whatsapp: PHONE });
    const [, j] = await send(b.session, { to: buyer.user.id, kind: 'whatsapp' });
    const [st, u] = await call('POST', '/api/messages/unsend', { id: j.message.id }, b.session);
    assert.equal(st, 200, u.error);
    assert.ok(!u.message.card);
  });
});

describe('Yönetici görünümü', () => {
  test('yalnız yönetici okur', async () => {
    const b = await bankAccount('Panel Bank');
    await save(b.session, { whatsapp: PHONE, ibans: [{ holder: 'Deneme Kişi', iban: IBAN_A }] });
    const mod = await h.account('Moderatör', 'moderator');
    let [st, j] = await call('GET', `/api/admin/coins-bank/pay?user=${b.user.id}`, null, mod.session);
    assert.equal(st, 403);
    const admin = await h.account('Yönetici', 'admin');
    [st, j] = await call('GET', `/api/admin/coins-bank/pay?user=${b.user.id}`, null, admin.session);
    assert.equal(st, 200, j.error);
    assert.equal(j.user.coinsBank, true);
    assert.equal(j.whatsapp, '+905550000000');
    assert.equal(j.ibans[0].holder, 'Deneme Kişi');
  });
});
