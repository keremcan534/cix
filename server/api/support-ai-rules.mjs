// Destek'te yapay zekâ yanıtı (support-ai.mjs): its pure half. Canlı ayarlar entries, what a call costs, which tickets
// are never sent, what is blanked out before sending, and which replies are thrown away. No database, no network.
import { checkText } from './contact-filter.mjs';

export const MODEL = 'claude-haiku-5-5';
/** The owners' ceiling (2 Dec 2026): never more than this in total, whatever Canlı ayarlar says. */
export const HARD_TOTAL_USD = 190;
export const NANO = 1_000_000_000;
/**
 * Claude Haiku 5.5, nano-dollars a token, for prompts up to 100.000 tokens (platform.claude.com pricing, 2 Dec 2026:
 * $0.10 in, $0.20 the dearest cache write, $0.01 cache read, $0.50 out a million). MAX_PROMPT_BYTES keeps a prompt far
 * below that. Nothing is cached today (no cache_control); the cache prices are here so a change can't go uncounted.
 */
export const PRICE = { input: 100, cacheWrite: 200, cacheRead: 10, output: 500 };
/** Thinking counts here too; enough for a short answer at low effort. */
export const MAX_TOKENS = 2_000;
export const MAX_PROMPT_BYTES = 60_000;
/** A ticket longer than this (its text and lines together) goes to staff. */
export const MAX_THREAD_CHARS = 4_000;
/** At most this many AI answers on one ticket, and this many calls for one person in 24 hours. */
export const MAX_REPLIES = 3;
export const MAX_PER_PERSON_DAY = 10;
export const MAX_REPLY_CHARS = 1_000;
/** Before an AI line's text for the person (app/src/lib/support-tickets.ts AI_PREFIX takes it off again). */
export const AI_PREFIX = 'Yapay zekâ yanıtı: ';
/**
 * When the AI has no answer for a general question, or its answer can't be shown, the person gets this instead of
 * silence (owners, 16 Dec 2026: TK-10003, TK-10004 waited with no word). Fixed text, nothing made up; the ticket stays
 * in the staff queue. The Yönetim odası is the owners' practice, not a screen: "genellikle".
 */
export const HOLD_REPLY = 'Talebini aldık; ekibimiz en kısa sürede sana dönecek. Bu arada Odalar sekmesinde genellikle açık olan Yönetim odasına girip ekipten bilgi alabilirsin.';
/** The model's reasons for handing over after which HOLD_REPLY is written (money, punishment and safety get none). */
export const HOLD_REASONS = ['bilgide_yok', 'anlasilmadi', 'diger'];

export const SUPPORT_AI_GROUP = 'Destek';
const onOff = (v) => (v === '1' ? 'açık' : 'kapalı');
export const SUPPORT_AI_AMOUNTS = {
  support_ai_on: {
    group: SUPPORT_AI_GROUP,
    field: 'supportAiOn',
    label: 'Destek: yapay zekâ yanıtı',
    default: 0,
    bounds: { min: 0, max: 1, step: 1 },
    unit: '',
    help: 'Açıkken yeni uygulamadan açılan taleplerdeki genel soruları yapay zekâ (Claude Haiku) yanıtlar; para, ceza, şikâyet ve hesap sorunları personele kalır. Talep metni Anthropic’e gider (ad, ID ve fotoğraf gitmez). Sunucuda anahtar yoksa açık olsa da çalışmaz. 1: açık, 0: kapalı.',
    text: (a, b) => `Destekte yapay zekâ yanıtı: ${onOff(a)} → ${onOff(b)}.`,
  },
  support_ai_total_usd: {
    group: SUPPORT_AI_GROUP,
    field: 'supportAiTotalUsd',
    label: 'Destek yapay zekâsı: toplam sınır (dolar)',
    default: HARD_TOTAL_USD,
    bounds: { min: 1, max: HARD_TOTAL_USD, step: 1 },
    unit: ' dolar',
    help: `Başından beri harcanan toplam bu sınıra gelince yapay zekâ durur, talepler personele kalır. Kendiliğinden sıfırlanmaz. En çok ${HARD_TOTAL_USD} dolar.`,
    text: (a, b) => `Destek yapay zekâsının toplam sınırı ${a} → ${b} dolar.`,
  },
  support_ai_daily_usd: {
    group: SUPPORT_AI_GROUP,
    field: 'supportAiDailyUsd',
    label: 'Destek yapay zekâsı: günlük sınır (dolar)',
    default: 5,
    bounds: { min: 1, max: 20, step: 1 },
    unit: ' dolar',
    help: 'Bir günde (Türkiye saatiyle) en çok bu kadar harcanır; dolunca ertesi güne kadar talepler personele kalır.',
    text: (a, b) => `Destek yapay zekâsının günlük sınırı ${a} → ${b} dolar.`,
  },
};

/** What a call can cost at most: a token is at least one byte of the prompt. */
export const worstNano = (promptBytes) => promptBytes * PRICE.input + MAX_TOKENS * PRICE.output;

const count = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
/** What the API says a call cost, or null when its usage can't be read (the reserve is kept then). */
export function costNano(usage) {
  const i = count(usage?.input_tokens);
  const o = count(usage?.output_tokens);
  if (i === null || o === null) return null;
  return i * PRICE.input + (count(usage.cache_creation_input_tokens) ?? 0) * PRICE.cacheWrite + (count(usage.cache_read_input_tokens) ?? 0) * PRICE.cacheRead + o * PRICE.output;
}

// --- Which tickets are never sent ---------------------------------------------------------------------------------
/** Categories the AI may look at; the others are always staff's. */
export const AI_CATEGORIES = ['Teknik', 'Üyelik', 'Kazanç', 'Ödeme', 'Ajans'];

/** Lower case, Turkish letters as plain ones, one space between words. */
export const plain = (s) =>
  String(s ?? '')
    .toLocaleLowerCase('tr')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/ı/g, 'i')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

// Word beginnings (plain letters): money that went wrong, punishments, safety, age, law, and asking for a person.
const STAFF_STARTS = [
  ...['iade', 'iadesi', 'geri ode', 'geri al', 'dolandir', 'sahte', 'calindi', 'calinm', 'caldi', 'hack', 'ele gecir', 'sifrem', 'sifresi'],
  ...['gelmedi', '(?:jeton|elmas|para|odeme|hediye|odul|kod)[a-z]* gelmiyor', 'yansima', 'yuklenme', 'gecmedi', 'gorunmuyor', 'eksik', 'kaybol', 'kayip', 'silindi', 'silinmis', 'kesildi', 'cekildi', 'yanlislikla', 'fazla cek', 'iki kez', 'dekont', 'hesabimdan', 'alamadim', 'alamiyorum'],
  ...['banlan', 'banla', 'banim', 'yasakla', 'kapatildi', 'askiya', 'kisitla', 'ceza', 'itiraz', 'sikayet', 'susturuld', 'susturulm'],
  ...['dava', 'avukat', 'savci', 'polis', 'mahkeme', 'hukuk', 'tuketici'],
  ...['intihar', 'oldur', 'olecegim', 'tehdit', 'taciz', 'santaj', 'cocuk', 'cocug', 'resit', 'yasindayim', 'yasim', 'ciplak', 'mustehcen', 'tecavuz', 'zorbal'],
  ...['yetkili', 'temsilci', 'gercek kisi', 'gercek insan', 'canli destek', 'insanla'],
];
const STAFF_WORDS = ['ban', 'bani', 'kvkk', 'operator'];
const STAFF_RE = new RegExp(`(?:^| )(?:${STAFF_STARTS.join('|')})|(?:^| )(?:${STAFF_WORDS.join('|')})(?= |$)`);

/**
 * Why this ticket is staff's without asking the AI, or null. `texts`: what the person wrote, the ticket's own text first.
 */
export function staffReason(ticket, texts) {
  if (ticket.feedback) return 'feedback';
  if (!AI_CATEGORIES.includes(ticket.category)) return 'category';
  if (ticket.photos?.length) return 'photos';
  if (texts.join('\n').length > MAX_THREAD_CHARS) return 'long';
  if (texts.some((t) => STAFF_RE.test(plain(t)))) return 'words';
  return null;
}

// --- What is blanked out before sending ---------------------------------------------------------------------------
/**
 * The text without e-mail addresses, links, handles, IBANs and long numbers. A lone 8-digit number is the person's own
 * user ID (users.public_no): it says "[ID]", so the model reads a general question with an ID in it as one, not as an
 * account's problem (owners, 16 Dec 2026: TK-10003).
 */
export const redact = (s) =>
  String(s ?? '')
    .replace(/[\p{L}\p{N}._%+-]+\s?@\s?[\p{L}\p{N}.-]+\.\p{L}{2,}/gu, '[e-posta]')
    .replace(/(?:https?:\/\/|www\.)\S+/giu, '[bağlantı]')
    .replace(/(?<![\p{L}\p{N}])TR(?:[\s.-]?\d){10,26}/giu, '[IBAN]')
    .replace(/(?<![\p{L}\p{N}])@[\p{L}\p{N}_.]{2,}/gu, '[kullanıcı adı]')
    .replace(/(?<![\p{L}\p{N}+])\d{8}(?![\p{L}\p{N}])/gu, '[ID]')
    .replace(/\+?\d(?:[\s().\-/]{0,2}\d){6,}/gu, '[numara]');

// --- Which replies are thrown away --------------------------------------------------------------------------------
// Nobody looked at the account and nothing was done on it, so a reply that says so, or promises it, is not shown.
const PROMISE =
  /(?:^| )(?:iade(?:n|niz)? (?:et|ed|yap|al|onay)|iadeniz|(?:yukle|ekle|tanimla|yatir)(?:dik(?!ce)|dim|yoruz|yecegiz|ndi(?!yse|g)|necek|diler)|gonder(?:dik(?!ce)|dim|iyoruz|ecegiz|ildi(?!yse|g))|(?:ban|ceza|kisitlama|yasak)\p{L}* (?:kaldir|kalk|ac)|hesab\p{L}* (?:incele|bakt|actik|actim|onayla|kontrol et)|islem\p{L}* (?:ettik|yaptik|onaylandi|tamamlandi)|garanti|soz ver|telafi|hediye ed)/u;
const digitsOf = (s) => (s.match(/\d[\d.,]*/g) ?? []).map((x) => x.replace(/\D/g, '')).filter((x) => x.length > 1);

/**
 * Why a reply can't be shown, or null: too long or empty, a contact detail or link, a promise nobody made, or a number
 * of two or more digits that is neither in `knowledge` nor in what the person wrote.
 */
export function replyProblem(reply, knowledge, asked = '') {
  const s = typeof reply === 'string' ? reply.trim() : '';
  if (s.length < 2) return 'empty';
  if (s.length > MAX_REPLY_CHARS) return 'long';
  if (!checkText(s).ok || /https?:|www\./i.test(s)) return 'contact';
  if (PROMISE.test(plain(s))) return 'promise';
  const known = new Set([...digitsOf(knowledge), ...digitsOf(asked)]);
  if (digitsOf(s).some((n) => !known.has(n))) return 'number';
  return null;
}
