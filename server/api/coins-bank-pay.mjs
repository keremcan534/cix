// Coins Bank ödeme bilgileri (owners, 14 Dec 2026): a Coins Bank keeps its WhatsApp number and up to IBAN_MAX IBANs
// once, and sends them into a chat with one tap as a card ("WhatsApp'tan yaz", "IBAN'ı kopyala") instead of typing them
// for every buyer.
//
//   GET  /api/coins-bank/pay                                      (Coins Bank) → { whatsapp, ibans, updatedAt }
//   POST /api/coins-bank/pay   { whatsapp, ibans: [{ id?, holder, iban, bank?, note? }] }  (Coins Bank) → the same
//   POST /api/coins-bank/send  { to, kind: 'whatsapp' | 'iban', iban?: <id>, ref }        (Coins Bank) → { message, replay }
//   GET  /api/admin/coins-bank/pay?user=                          (admin, the panel) → { user, whatsapp, ibans, updatedAt }
//
// Only a coins_bank account saves or sends them (403 for anyone else); nobody but the bank and admins reads them. An
// IBAN is checked (country length, mod 97); Ad Soyad is required; a Turkish IBAN's bank is filled in from its code when
// left empty. A sent card is a copy of the details at that moment (messages.card): a bank that changes its IBAN later
// doesn't change what a buyer already received, which is what they paid to. The message's text says the same in words,
// so older apps show it as a message. Sending goes through messages.mjs sendCard (mute, speed, block, privacy).
import crypto from 'node:crypto';

import { HttpError, auth, db, publicNoOf, readJson, userId } from './core.mjs';
import { sendCard } from './messages.mjs';
import { BANK_MAX, IBAN_MAX, NOTE_MAX, bankOfIban, cardText, cleanLine, holderError, ibanError, normalizeIban, normalizeWhatsapp } from './pay-info-rules.mjs';

const ONLY_BANK = 'Yalnızca Coins Bank hesapları ödeme bilgisi ekleyip gönderebilir';
const ID = /^[a-z0-9]{1,16}$/;

async function bank(req) {
  const u = await auth(req);
  if (u.role !== 'coins_bank') throw new HttpError(403, ONLY_BANK);
  return u;
}

async function adminOf(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}

const viewOf = (row) => ({ whatsapp: row?.whatsapp ?? null, ibans: Array.isArray(row?.ibans) ? row.ibans : [], updatedAt: row?.updated_at ?? null });
const read = async (uid) => viewOf((await db.query('SELECT whatsapp, ibans, updated_at FROM coins_bank_pay WHERE user_id = $1', [uid])).rows[0]);

/** The whole set as sent, checked; a 400 that says which row and what to fix. */
function parse(b) {
  let whatsapp = null;
  if (b.whatsapp !== undefined && b.whatsapp !== null && String(b.whatsapp).trim() !== '') {
    whatsapp = normalizeWhatsapp(String(b.whatsapp));
    if (!whatsapp) throw Object.assign(new HttpError(400, 'WhatsApp numarası geçerli değil; ülke koduyla yaz (ör. +90 5xx xxx xx xx).'), { extra: { field: 'whatsapp' } });
  }
  const list = b.ibans ?? [];
  if (!Array.isArray(list)) throw new HttpError(400, 'Geçersiz IBAN listesi');
  if (list.length > IBAN_MAX) throw new HttpError(400, `En fazla ${IBAN_MAX} IBAN ekleyebilirsin.`);
  const seen = new Set();
  const ibans = list.map((x, i) => {
    if (!x || typeof x !== 'object') throw new HttpError(400, 'Geçersiz IBAN kaydı');
    const where = list.length > 1 ? `${i + 1}. IBAN: ` : '';
    const fail = (msg, field) => Object.assign(new HttpError(400, `${where}${msg}`), { extra: { field, index: i } });
    const hErr = holderError(x.holder);
    if (hErr) throw fail(hErr, 'holder');
    const iErr = ibanError(x.iban);
    if (iErr) throw fail(iErr, 'iban');
    const iban = normalizeIban(x.iban);
    if (seen.has(iban)) throw fail('Bu IBAN listede iki kez var.', 'iban');
    seen.add(iban);
    const typedBank = cleanLine(x.bank);
    if (typedBank.length > BANK_MAX) throw fail(`Banka adı en fazla ${BANK_MAX} karakter olabilir.`, 'bank');
    const note = cleanLine(x.note);
    if (note.length > NOTE_MAX) throw fail(`Not en fazla ${NOTE_MAX} karakter olabilir.`, 'note');
    const id = typeof x.id === 'string' && ID.test(x.id) ? x.id : crypto.randomBytes(5).toString('hex');
    return { id, holder: cleanLine(x.holder), iban, bank: typedBank || bankOfIban(iban), note };
  });
  // Ids are the phone's handle for "which IBAN": two rows never share one.
  const ids = new Set();
  for (const x of ibans) {
    if (ids.has(x.id)) x.id = crypto.randomBytes(5).toString('hex');
    ids.add(x.id);
  }
  return { whatsapp, ibans };
}

export const coinsBankPayRoutes = {
  async 'GET /api/coins-bank/pay'(req) {
    const u = await bank(req);
    return read(u.id);
  },

  async 'POST /api/coins-bank/pay'(req) {
    const u = await bank(req);
    const { whatsapp, ibans } = parse(await readJson(req));
    await db.query(
      `INSERT INTO coins_bank_pay (user_id, whatsapp, ibans, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (user_id) DO UPDATE SET whatsapp = EXCLUDED.whatsapp, ibans = EXCLUDED.ibans, updated_at = now()`,
      [u.id, whatsapp, JSON.stringify(ibans)],
    );
    return read(u.id);
  },

  async 'POST /api/coins-bank/send'(req) {
    const u = await bank(req);
    const b = await readJson(req);
    const to = userId(b.to, 'alıcı');
    const info = await read(u.id);
    let card;
    if (b.kind === 'whatsapp') {
      if (!info.whatsapp) throw Object.assign(new HttpError(409, 'Önce WhatsApp numaranı ekle (Coins Bank › Ödeme bilgilerim).'), { extra: { code: 'no_pay_info' } });
      card = { kind: 'whatsapp', phone: info.whatsapp };
    } else if (b.kind === 'iban') {
      if (!info.ibans.length) throw Object.assign(new HttpError(409, 'Önce IBAN ekle (Coins Bank › Ödeme bilgilerim).'), { extra: { code: 'no_pay_info' } });
      const x = b.iban === undefined || b.iban === null ? (info.ibans.length === 1 ? info.ibans[0] : null) : info.ibans.find((i) => i.id === b.iban);
      if (!x) throw Object.assign(new HttpError(409, 'Bu IBAN artık kayıtlı değil; listeden yeniden seç.'), { extra: { code: 'iban_gone' } });
      card = { kind: 'iban', holder: x.holder, iban: x.iban, bank: x.bank || '', note: x.note || '' };
    } else throw new HttpError(400, 'Geçersiz gönderim türü');
    return sendCard(u, to, cardText(card), card, b.ref);
  },

  /** A Coins Bank's details as staff see them (the panel's Kullanıcılar › Ödeme bilgileri; read only). */
  async 'GET /api/admin/coins-bank/pay'(req, url) {
    await adminOf(req);
    const uid = userId(url.searchParams.get('user'), 'kişi');
    const p = (await db.query('SELECT id, name, role, public_no FROM users WHERE id = $1', [uid])).rows[0];
    if (!p) throw new HttpError(404, 'Kullanıcı bulunamadı');
    return { user: { id: p.id, name: p.name, publicNo: publicNoOf(p), coinsBank: p.role === 'coins_bank' }, ...(await read(uid)) };
  },
};
