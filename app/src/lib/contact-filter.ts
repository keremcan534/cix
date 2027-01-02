// Contact filter for text other people see (owner rule: no phone numbers, IBANs or social media names and
// abbreviations in the app). The same rules as the server (server/api/contact-filter.mjs), ported line by line
// so the app refuses exactly what the server refuses, before anything is sent; tests/contact-filter.test.ts
// runs the shared corpus through both and pins the lists together. Change one side, change the other.
//
// A text that carries a phone number, an IBAN / bank account / card number, a payment app or crypto wallet, an
// e-mail address, a link, an @handle or a social media name is refused, never masked: the screen keeps the text
// in its input and shows CONTACT_MESSAGE. Each refusal is counted with where and what was refused
// (onContactRefusal): staff read the lines that brought an automatic mute (owners, 13 Dec 2026).
//
// The text is normalised first: NFKC (full-width, styled and circled letters and digits), invisible and
// combining characters removed, Cyrillic/Greek/small-capital look-alikes read as Latin, other scripts' digits
// read as 0-9, dot look-alikes ('。', '•', '{.}') read as dots, Turkish case and diacritics folded (İ/ı → i,
// ş → s …). Each detector then reads its own view: phone and IBAN a digit view (letters that look like digits
// inside a number read as digits, Turkish and English number words read as numbers, punctuation and joining
// words like 've' between the groups skipped), the word detectors a word view (leetspeak, spaced, dotted or
// underscored letters, repeated letters, one typo, Turkish suffixes).
// Ordinary text keeps working: prices and coin amounts, lists of amounts, gift counts, ages, years, times,
// dates, scores, room numbers and the in-app IDs (8-digit user ID, 8-digit room code, 7-digit Aile ID).
//
// Pure module (no React Native imports), so it is unit tested.
//
//   checkText(text)                   → { ok: true } | { ok: false, category }
//   checkSequence(previous, current)  → same, for a number typed over several short messages
//   checkRival(previous, current)     → same, for another app's name after talk of an app
//   isNumberOnly(text)                → whether a message is only digits and number words
//   setRules(overrides), resetRules() → live settings over DEFAULT_RULES (lists and thresholds)
// App only (not in the server module):
//   contactRefusal(texts, place)      → CONTACT_MESSAGE when a screen must not send, else null (and counts it)
//   fieldRefusal()                    → the same for a field checked when editing ends: each text counted once
//   messageRefusal(thread, text, place), noteSent(thread, text)
//                                     → the same for chat lines, with numbers split over a few messages
//   isContactBlocked(error)           → a server refusal (400 code contact_blocked); refusalTitle for its alert
//   noteContactStrike(answer), getContactStrike(), onContactStrike(fn), strikeWarning(strike)
//                                     → what the server said about the latest refusal: tries left before the
//                                       automatic mute (5 in an hour → 1 hour without messages), or that it began

import type { SanctionView } from '@/lib/api';
import { SWEAR_MESSAGE, checkSwear } from '@/lib/swear-filter';

export const CONTACT_MESSAGE = 'Güvenliğin için telefon numarası, IBAN, e-posta, bağlantı veya sosyal medya hesabı paylaşılamaz.';
/** Title of the alert on screens that show errors as alerts. */
export const CONTACT_TITLE = 'İletişim bilgisi paylaşılamaz';

/** When a text holds several kinds of contact detail, the first one here is the one reported. */
export const CATEGORIES = ['phone', 'iban', 'payment', 'email', 'link', 'handle', 'social'] as const;
export type ContactCategory = (typeof CATEGORIES)[number];
export type ContactVerdict = { ok: true } | { ok: false; category: ContactCategory };

type WordCategory = 'iban' | 'payment' | 'email' | 'link' | 'social';
type Ambiguity = 'place' | 'of' | 'gg' | 'named';
/** 'rival' and 'name': rivalApps and rivalNames below. */
type Mode = Ambiguity | 'rival' | 'name';

export type ContactRules = {
  words: Record<WordCategory, string[]>;
  ambiguous: Record<string, Ambiguity>;
  rivalApps: string[];
  rivalNames: string[];
  rivalWords: string[];
  rivalTalk: string;
  rivalMaxWords: number;
  placeTriggers: string[];
  ofTriggers: string[];
  ordinary: Record<string, string[]>;
  allowWords: string[];
  fuzzy: string[];
  fuzzyMinLength: number;
  fuzzyAllow: string[];
  leetMinLength: number;
  splitMinLength: number;
  suffix: string;
  shortSuffix: string;
  phrases: Partial<Record<WordCategory, string[]>>;
  phoneContext: string[];
  bankContext: string[];
  accountContext: string[];
  accountWeak: string[];
  accountPhrase: string;
  accountDigits: number;
  accountWeakDigits: number;
  amountWords: string[];
  longDigits: number;
  wholeDigits: number;
  userId: { pattern: string; from: number; step: number };
  numberJoiners: string[];
  numberPlus: string[];
  tlds: string[];
  wordyTlds: string[];
  linkTriggers: string[];
  ownLinks: string[];
  spacedTlds: string[];
  spelledTlds: string[];
  ibanLengths: Record<string, number>;
  numberWords: Record<string, number>;
  sequence: { windowSeconds: number; maxMessages: number; maxChars: number };
};

/**
 * Lists and thresholds (equal to the server's DEFAULT_RULES; a test checks it). Words are written as the
 * normaliser leaves them: lowercase ASCII, ı → i, ş → s, ç → c, ğ → g, ö → o, ü → u. In the context lists an
 * entry starting with '=' must be the whole word; the others match the start of a word.
 */
export const DEFAULT_RULES: ContactRules = {
  // Names of contact channels, by category. Matched at the start of a word, followed by nothing or a Turkish
  // suffix ('instadan', 'wp'den'), also spelled out ('i n s t a', 'w.p', 'i_n_s_t_a'), split ('insta gram'),
  // in leetspeak ('1nst4') and with repeated letters ('instaaa'). Words shorter than leetMinLength match only
  // as typed.
  words: {
    iban: ['iban'],
    payment: [
      'papara', 'ininal', 'tosla', 'paycell', 'payfix', 'paypal', 'enpara', 'westernunion',
      'binance', 'binans', 'btcturk', 'paribu', 'bybit', 'kucoin', 'usdt', 'metamask', 'trustwallet',
    ],
    email: ['gmail', 'hotmail', 'outlook', 'yandex', 'icloud', 'yahoo', 'protonmail', 'gmx', 'mailru', 'mail', 'email', 'eposta'],
    // Link shorteners and link pages, also typed without the dot ('t me ayse', 'x com ayse').
    link: ['linktree', 'tinyurl', 'shorturl', 'tme', 'wame', 'xcom'],
    social: [
      'instagram', 'insta', 'inst', 'ig',
      // Typed without its vowels to get past (owners, 19 Dec 2026: 'İnsgrm', 'Tigrm').
      'insgrm', 'insgram', 'instgrm', 'instgr', 'insgr', 'ingrm', 'tigrm', 'tlgrm', 'telgrm', 'tgrm', 'tligrm', 'whtsp', 'whtsapp', 'wtsp', 'wtsapp', 'vtsp', 'snpchat', 'snpcht', 'fcbk', 'fcbook',
      // More of the same inside the app (owners, 1 Jan 2027: 'intgrm', 'intrm'), and its letters swapped ('intsa').
      'intgrm', 'intrm', 'intgram', 'intgr', 'intg', 'instg', 'instrm', 'intsgrm', 'isntgrm', 'istgrm', 'itgrm', 'igrm', 'nstgrm', 'enstgrm', 'enstagram', 'intagrm', 'intrgm', 'intsa', 'isnta', 'itnsa', 'instga', 'imsta',
      'whatsapp', 'whatsap', 'watsap', 'vatsap', 'vatsab', 'wp', 'wsp', 'wa',
      'telegram', 'tele', 'tg', 'tlg',
      'snapchat', 'snap', 'sc',
      'tiktok', 'tt',
      'facebook', 'face', 'feysbuk', 'feyzbuk', 'fb', 'messenger', 'mesenger', 'facetime',
      'twitter', 'twiter', 'twitir', 'tvitir', 'tweet',
      'discord', 'diskord', 'dc',
      'youtube', 'yutup', 'yutub', 'yt',
      'twitch', 'twic', 'kick', 'threads',
      'signal', 'viber', 'vayber', 'skype', 'skayp', 'line', 'wechat', 'kakaotalk', 'imo', 'bip',
      'tango', 'bigo', 'azar', 'yalla', 'hago', 'likee', 'mico', 'starmaker', 'chamet', 'tantan', 'uplive', 'poppo', 'litmatch',
      'soulchill', 'kwai', 'omegle', 'ometv',
      'tinder', 'bumble', 'badoo', 'onlyfans', 'fansly', 'of',
      'linkedin', 'pinterest', 'reddit', 'vk', 'vkontakte',
      // Other voice, live and video chat apps with a name that is no word here (owners, 19 Dec 2026: the store's
      // searches in Turkey and the BTK lists of 2025-26); the ones that are also words or names are in rivalApps.
      'sugo', 'welive', 'chatspin', 'camsea', 'livu', 'streamkar', 'buzzcast', 'olamet', 'guroja', 'gogolive', 'vocoo', 'blindid',
      'tanchat', 'fofochat', 'wyak', 'witok', 'funup', 'oichat', 'cheero', 'lopme', 'liveme', 'joychat', 'aveola', 'matchpub',
      'plamfy', 'chattygo', 'vivolive', 'fogolive', 'matemet', 'tenderu', 'siberalem', 'somatch', 'voxparty', 'songora', 'vparty',
      'chingari', 'bunchat', 'hiparty', 'haloparty', 'yoparti', 'aloparty', 'lohachat', 'potalive', 'zaffalive', 'nimotv', 'weparty',
      // The rest of the sector (owners, 28 Dec 2026: 'sektördeki tüm uygulamaları yaz'; server rival-apps.mjs has them all).
      'soulstar', 'yaahlan', 'talaparty', '4fun', '4party', 'wejoy', 'partyhero', 'yonoparty', 'olaparty', 'sarachat', 'yuvachat', 'kkchat',
      'beelachat', 'wechill', 'voolaa', 'voxie', 'binmo', 'fabystar', 'talkhouse', 'talkinch', 'castchat', 'starxen', 'raidcall', 'turkcord',
      'clubhouse', 'wakie', 'spooncast', 'weelife', 'trovo', 'nonolive', 'vigolive', 'vigovideo', 'superlive', 'nikilive', 'crushlive', 'novalive',
      'mangolive', 'alohalive', 'ashalive', 'fireflylive', 'uhulive', 'c2live', 'bobbolive', 'peplive', 'elelive', 'boloup', 'hypizo', 'orva',
      'ayvo', 'camsurf', 'chatroulette', 'chathub', 'coomeet', 'camfrog', 'paltalk', 'livaup', 'levoo', 'poqe', 'mirami', 'vubs', 'tolky',
      'funuo', 'nopsy', 'flamya', 'magmug', 'yfuns', 'livego', 'yallachat', 'fubby', 'yanvo', 'kisslive', 'connected2me', 'pembepanjur', '99turkiye',
      'gonuldensevenler', 'yonja', 'freka', 'anonya', 'taksimchat', 'duladul', 'meeterview', 'ribony', 'vebuu', 'wamba', 'lovoo', 'happn', 'okcupid',
      'jaumo', 'skout', 'waplog', 'topface', 'mingle2', 'loveplanet', 'lavinsta', 'zoosk', 'taimi', 'grindr', 'scruff', 'spavra', 'kipyo', 'qulo',
      'knuddels', 'hellotalk', 'polychat', 'zepeto',
    ],
  },
  // Words that are also ordinary words or abbreviations:
  //   place — only with a place suffix ('tango'da', 'bip'e') or a channel word right after ('line id')
  //   of    — only with an account word right after ('of hesabım', 'OF linkim'); 'of ya' and 'of, sayfa
  //           açılmıyor' are a sigh
  //   gg    — unless it follows 'gg' ('gg wp')
  //   named — only with a name right after ('mailim ayse05'); 'mailime kod gelmedi' names no address
  ambiguous: {
    tele: 'place', kick: 'place', line: 'place', bip: 'place', tango: 'place', azar: 'place', yalla: 'place',
    of: 'of', wp: 'gg', mail: 'named', email: 'named', eposta: 'named',
  },
  // Other apps whose names are also words, syllables or people's names. Typed alone they pass ('Zili'); they count
  // beside an app word ('zili uygulaması', 'zili indir') or, as a short message, after one in the same talk
  // (checkRival: 'Uygulama' … 'Zili'). rivalNames are also given names or words of every day: only right before 'uygulaması' or 'app'.
  rivalApps: [
    'zili', 'hiya', 'yoho', 'falla', 'voya', 'viya', 'higo', 'tigo', 'migo', 'saada', 'soyo', 'yoso', 'yula', 'jaco', 'jado', 'kiko',
    'kito', 'chato', 'bling', 'linko', 'lama', 'ume', 'omega', 'papaya', 'winko', 'ohla', 'hiyo', 'meego', 'vividi', 'tumile', 'halive',
    'helloyo', 'minichat', 'hichat', 'partyyou', 'partystar', 'gameparty', 'hijoy', 'youstar', 'weplay', 'catchii', 'yapie', 'toptop',
    'hovarda', 'hornet', 'yohib', 'chamoji', 'zeetok', 'talkin', 'habi', 'younow',
    'yoyo', 'ahlan', 'taka', 'funni', 'hoby', 'hicat', 'vova', 'ukaz', 'nahki', 'yoki', 'yoomi', 'sohi', 'mollo', 'ezzo', 'yayya', 'laka',
    'topvoice', 'weroom', 'halame', 'talktalk', 'hakuna', 'liveu', 'dlive', 'sango', 'kimy', 'tikko', 'tiko', 'soop', 'sociable', 'erra', 'vone',
    'matchu', 'mako', 'bermuda', 'hiyak', 'hulo', 'migu', 'omi', 'omo', 'soyou', 'monkey', 'holla', 'justalk', 'randoo', 'chatup', 'ecift', 'mamba',
    'blued', 'hily', 'muzz', 'muslima', 'bumpy', 'flava', 'yubo', 'meetme', 'sayhi', 'moco', 'tandem', 'superchat',
  ],
  rivalNames: [
    'layla', 'xena', 'laika', 'mory', 'amar', 'elele',
    'mira', 'tala', 'tami', 'tana', 'shahla', 'sadiq', 'junko', 'vava', 'haza', 'hapi', 'maza', 'haco', 'hoop', 'yari', 'lokum', 'fistik', 'popup',
    'goodnight', 'azal', 'nasipse', 'goygoy', 'fingirdek', 'tada', 'dobi',
  ],
  rivalWords: ['uygulama', '=app', '=appi', '=appte', 'aplikasyon', 'platform', '=indir', '=indirsene', '=indirin', '=indirip', '=indirdin', '=indirdim'],
  // 'zil' is a bell: 'okul zili çaldı', 'telefonun zili'.
  rivalTalk: '(?<![a-z0-9])(?:uygulama|aplikasyon|platform|app(?![a-z])|bas?ka\\s+(?:bir?\\s+)?yer)',
  rivalMaxWords: 4,
  placeTriggers: ['uygulama', 'app', '=indir', 'esles', 'goruntulu', 'hesap', 'hesab', 'profil', 'ludo', 'yayin', 'kanal', 'grup', 'grub', 'kullanici', 'sunucu', '=id', '=idm', '=idim', '=idsi'],
  ofTriggers: ['link', 'hesap', 'hesab', 'abone', 'sayfam', 'sayfan', 'sayfas', 'icerik', 'uyelik', 'profil', 'kanal'],
  // A channel word does not count when the text has one of these words for its everyday meaning: 'FB kazandı
  // mı?' (Fenerbahçe), 'tangoda dans ettik', 'face kremi', 'DC filmleri', 'tele kanal değiştir'.
  ordinary: {
    zili: ['kapi', 'okul', 'caldi', 'caliyor', 'calsin', 'calinca', 'telefon', 'duy', 'ders', 'teneffus', 'alarm', 'melodi', 'bisiklet', 'bas'],
    lama: ['hayvan', 'deve', 'tukur'],
    fb: [
      '=gs', '=bjk', '=ts', '=mac', '=maci', '=macta', '=mactan', '=gol', '=lig', '=skor', 'derbi', 'taraftar', 'fener', 'galatasaray',
      'besiktas', 'trabzon', 'sampiyon', 'futbol', '=kazandi', '=kazanir', 'kazanacak', '=kaybetti', '=yendi', '=yenildi', 'yenilg',
      'berabere', 'transfer', 'kupa', 'stad', 'tribun', 'forma', '=puan', 'puani', 'kadro', 'futbolcu', 'basketbol', 'voleybol', '=uefa',
    ],
    tango: ['dans', 'pist', 'kurs', 'muzik', 'sarki', 'arjantin', 'orkestra', 'vals', 'salsa'],
    tele: ['izle', 'kumanda', 'degistir', 'dizi', 'film', 'reklam', 'haber', 'program', 'ekran', 'sesini', 'kapat'],
    face: ['krem', 'maske', 'cilt', 'makyaj', 'serum', 'tonik', 'temizle', 'peeling', '=id', '=yuz', 'yuzum', 'yuzun', '=to'],
    dc: ['film', 'comics', 'marvel', 'evren', 'kahraman', 'batman', 'superman', 'joker', 'cizgi', 'dizi', 'akim', 'adaptor', 'sarj', 'volt', 'motor',
      '=oldum', '=oldu', '=oluyorum', '=oluyor', '=atiyor', '=atti', '=atmis', 'koptu', 'kopuyor', 'internet', '=net', 'baglanti', 'dustum', 'dustu', 'dusuyor', '=lag', '=ping'],
    azar: ['isit', '=yedi', '=yedim', '=yedin', 'yiyor', 'ettim', '=etti', 'ediyor', '=eder', 'anne', 'baba', 'ogretmen', 'patron'],
    // İtiraz incelemesi (16 Dec 2026): room chat lines refused as 'social' for a phone's "signal yok", the gamers'
    // "dc oldum" (disconnected, in dc above) and "face to face" (face above).
    signal: ['=yok', 'zayif', 'cekmiyor', '=cekmez', 'gitti', 'gelmiyor', 'kesil', 'kotu', 'sebeke', '=bar', 'internet', 'kopuyor', 'full'],
  },
  // Everyday words that a channel name plus a suffix would read as ('iğde' is a tree, not 'ig' + 'de'); typed
  // with an apostrophe ('ig'de', 'tantan'a') they are the channel again. 'ilk 3'e girdik' read as 'likee'.
  allowWords: ['=igde', 'tantana', '=ilk'],
  // One typo away from these also counts (one word; a wrong, missing, extra or swapped letter; w read as v;
  // at least fuzzyMinLength letters once repeated letters are collapsed; the first letter may only go
  // missing from names of 8 letters or more: 'nstagram'); fuzzyAllow are real words that are one typo away.
  fuzzy: [
    'instagram', 'telegram', 'whatsapp', 'watsap', 'vatsap', 'facebook', 'feysbuk', 'snapchat', 'discord', 'youtube', 'messenger', 'twitter',
    'tiktok', 'vayber', 'linkedin', 'pinterest', 'onlyfans', 'threads', 'starmaker', 'kakaotalk', 'vkontakte', 'hotmail', 'outlook',
    'yandex', 'protonmail', 'binance',
  ],
  fuzzyMinLength: 6,
  fuzzyAllow: ['telgraf', 'telegraf', 'tiktik'],
  leetMinLength: 4, // shorter words ('ig', 'wp', 'tt') are not read through leetspeak: '7'te' is not 'tt'
  splitMinLength: 5, // a word split over two or three pieces ('you tube') counts from this length
  // Turkish suffixes after a channel name: plural, possessive, case, -ki, a few copulas. No verb endings, so
  // 'tosladım' (I bumped into) stays a verb. Short words take fewer, so 'iğne' is not 'ig' + 'ne'.
  suffix:
    '(?:lar|ler)?(?:imiz|umuz|iniz|unuz|lari|leri|miz|muz|niz|nuz|im|um|in|un|si|su|i|u|m|n)?' +
    '(?:ndaki|ndeki|daki|deki|taki|teki|ndan|nden|dan|den|tan|ten|nda|nde|da|de|ta|te|nin|nun|in|un|yla|yle|la|le|yi|yu|ni|nu|ya|ye|na|ne|i|u|a|e)?' +
    '(?:ki)?(?:yim|yum|yiz|yuz|dir|dur|tir|tur)?',
  shortSuffix: '(?:m|im|um)?(?:daki|deki|taki|teki|dan|den|tan|ten|da|de|ta|te|yla|yle|la|le|yi|yu|ya|ye|a|e)?',
  // Euphemisms for a channel ('yeşil uygulamadan yaz'), as regular expressions over the normalised text.
  phrases: { social: ['(?:yesil|mavi|mor|pembe|sari|siyah|turuncu)\\s*(?:uygulama|uyg(?![a-z])|app(?![a-z]))', '(?:sosyal|sosyel|sosyl)\\s*(?:medya|media|hesa[bp])(?!(?:d[ae]|yi|yla)(?![a-z]))[a-z]*\\s+(?:[a-z]+\\s+){0,2}(?:ver|alabil|alay|alsam|at(?![a-z])|atar|atsana|yaz|soyle|paylas|gonder|ne(?![a-z])|nedir|var(?![a-z]))'] },
  // Phone numbers in other shapes count only with one of these words nearby, and not next to a bank word
  // ('kart numaram 5528 7900 1234 5672' is a card).
  phoneContext: ['=tel', 'telefon', 'numara', '=no', '=cep', '=gsm', '=hat', 'hatt', '=ara', 'aray', 'ulas', 'kaydet', 'whatsapp', '=wp'],
  bankContext: ['hesap', 'hesab', 'sube', 'kart', 'banka', 'troy', '=visa', 'master', 'ziraat', 'garanti', 'akbank', 'yapikredi', '=kredi', 'halkbank', 'vakifbank', 'denizbank', 'isbank', 'enpara', '=qnb', '=teb', '=ing', 'kuveyt', 'albaraka', 'iban'],
  // With one of these (or 'hesap no', 'kart numaram' …) a number of accountDigits or more is an account
  // number; with one of accountWeak (also everyday words: 'garanti', the in-app 'Jeton Bankası') one of
  // accountWeakDigits or more. Not an amount ('150000 TL', '₺150000', 'hesabımda 150000 jeton').
  accountContext: ['sube', 'ziraat', 'akbank', 'yapikredi', 'halkbank', 'vakifbank', 'denizbank', 'isbank', 'enpara', '=qnb', '=teb', '=ing', 'kuveyt', 'albaraka', 'iban', 'eft', 'havale', 'swift'],
  accountWeak: ['banka', 'garanti'],
  accountPhrase: '(?:hesap|hesab|kart)[a-z]*\\s*(?:no|numara)',
  accountDigits: 6,
  accountWeakDigits: 8,
  amountWords: ['tl', 'lira', '=try', 'jeton', 'coin', 'elmas', 'altin', 'puan', '=bin', 'milyon', 'milyar', 'dolar', 'euro', 'avro', '=usd', '=eur', 'sterlin', 'kurus', 'adet', 'tane', '=k', '=m'],
  longDigits: 16, // a number this long is a card or account number on its own
  wholeDigits: 7, // two numbers this long side by side are two numbers ('odalar 12345678 23456789'), not one
  // The in-app user ID (users.public_no, 238): 8 digits, given in order from 10100000, so beside a bank word
  // ('hesap no 10100042') it is not an account number. Only the numbers given so far (10xxxxxx): an account number
  // like 'garanti 12345678' is still one. Too short to hide a mobile number; the numbers next to it still count
  // ('10100042 5321234567'). About 900 000 accounts: before 10999999 the pattern needs widening.
  userId: { pattern: '10\\d{6}', from: 10000000, step: 1 },
  // Words between the groups of one number ('0532 ve 123 ve 45 ve 67'), and words for a plus sign.
  numberJoiners: ['ve', 'sonra', 'tire', 'bosluk', 'nokta', 'virgul', 'cizgi', 'eksi', 'and', 'then', 'dash', 'dot', 'space'],
  numberPlus: ['arti', 'plus'],
  // Domains: an unspaced 'name.tld' with one of these; spaced ('ayse . com') or spelled ('ayse nokta com')
  // only with spacedTlds / spelledTlds. wordyTlds are also everyday words after a full stop typed without a
  // space ('geldi.al bakalım', 'bitti.gg', 'yeter.be'): they count at the end of the text, before '/', ':' or
  // an apostrophe ('ayse.in'e'), or with a link word in the text. Left out on purpose: TLDs that are everyday
  // Turkish or English words or units (it, am, is, to, so, la, im, de, az, at, no, my, ma, id, ml, li, top,
  // pro, vip …).
  tlds: [
    'com', 'net', 'org', 'info', 'biz', 'xyz', 'me', 'io', 'co', 'ly', 'gd', 'gl', 'ee', 'be', 'gg', 'link', 'page', 'store', 'shop', 'site',
    'online', 'app', 'dev', 'tv', 'cc', 'ws', 'us', 'uk', 'ru', 'su', 'fr', 'nl', 'tr', 'eu', 'ai', 'in', 'live', 'club', 'fun', 'art', 'blog',
    'tech', 'space', 'website', 'cloud', 'life', 'world', 'email', 'social', 'chat', 'tk', 'ga', 'cf', 'gq', 'ua', 'kz', 'uz', 'ge', 'gov',
    'edu', 'mobi', 'ch', 'es', 'pl', 'se', 'ro', 'bg', 'lt', 'fi', 'pt', 'cz', 'hu', 'ca', 'au', 'jp', 'cn', 'kr', 'br', 'mx', 'ir', 'iq',
    'ae', 'qa', 'kw', 'pk', 'nz', 'ie', 'cy', 'by', 'md', 'rs', 'ba', 'hr', 'al', 'mk', 'xxx', 'porn', 'sex', 'dating', 'win', 'stream',
    'video', 'media', 'news', 'network', 'digital', 'agency', 'studio', 'games', 'fans', 'tube', 'cam', 'webcam',
  ],
  wordyTlds: ['al', 'be', 'gg', 'su', 'in', 'es', 'us', 'by'],
  // Our own addresses pass: the site ('similarclub.online/iphone.html', also with www) and our Google Play page (owners,
  // 29 Dec 2026). Only as typed here: no look-alike letters, no other subdomain, nothing after the name but its path.
  // What follows the name is still checked ('similarclub.online/@ayse').
  ownLinks: ['similarclub.online', 'play.google.com/store/apps/details?id=com.similarclub.app'],
  linkTriggers: ['adres', 'site', 'link', '=web', 'websit', '=url', 'tikla', 'domain'],
  spacedTlds: ['com', 'org', 'info', 'biz', 'xyz'],
  spelledTlds: ['com', 'kom', 'net', 'org', 'info', 'biz', 'xyz'],
  // IBAN lengths outside Turkey (TR is 26 and needs no checksum here).
  ibanLengths: {
    AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18,
    DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22, IL: 23,
    IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LI: 21, LT: 20, LU: 20, LV: 21, LY: 25, MC: 27, MD: 24, ME: 22, MK: 19, MR: 27,
    MT: 31, MU: 30, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24, SC: 31, SD: 18, SE: 24, SI: 19, SK: 24,
    SM: 27, SV: 28, TL: 23, TN: 24, UA: 29, VG: 24, XK: 20,
  },
  numberWords: {
    sifir: 0, bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9,
    on: 10, yirmi: 20, otuz: 30, kirk: 40, elli: 50, altmis: 60, yetmis: 70, seksen: 80, doksan: 90, yuz: 100,
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  },
  // A number typed over several messages: the sender's number-only messages (each at most maxChars long) in
  // one conversation within windowSeconds, at most maxMessages of them, read as one text.
  sequence: { windowSeconds: 180, maxMessages: 16, maxChars: 24 },
};

// --- Normalisation -----------------------------------------------------------------------------------------

const HOMOGLYPHS: Record<string, string> = {
  // Cyrillic
  а: 'a', в: 'b', е: 'e', ё: 'e', э: 'e', г: 'r', к: 'k', м: 'm', н: 'h', о: 'o', п: 'n', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', ь: 'b',
  ѕ: 's', і: 'i', ї: 'i', ј: 'j', ԁ: 'd', ԝ: 'w', һ: 'h', ӏ: 'l', ԛ: 'q', ү: 'y', ɡ: 'g',
  А: 'A', В: 'B', Е: 'E', Э: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', У: 'Y', Х: 'X', Ѕ: 'S', І: 'I', Ј: 'J', Ԁ: 'D', Ԝ: 'W',
  // Greek
  α: 'a', β: 'b', γ: 'y', ε: 'e', ζ: 'z', η: 'n', ι: 'i', κ: 'k', μ: 'u', ν: 'v', ο: 'o', ρ: 'p', σ: 'o', ς: 's', τ: 't', υ: 'u', χ: 'x', ω: 'w',
  Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X',
  // small capitals
  ᴀ: 'a', ʙ: 'b', ᴄ: 'c', ᴅ: 'd', ᴇ: 'e', ꜰ: 'f', ɢ: 'g', ʜ: 'h', ɪ: 'i', ᴊ: 'j', ᴋ: 'k', ʟ: 'l', ᴍ: 'm', ɴ: 'n', ᴏ: 'o', ᴘ: 'p',
  ʀ: 'r', ꜱ: 's', ᴛ: 't', ᴜ: 'u', ᴠ: 'v', ᴡ: 'w', ʏ: 'y', ᴢ: 'z',
};
const HOMOGLYPH_RE = new RegExp(`[${Object.keys(HOMOGLYPHS).join('')}]`, 'gu');
// Zero-width and other format characters, fillers that render as blank.
const INVISIBLE = /[\p{Cf}ᅟᅠㅤﾠ⠀᠎]/gu;
const ND = /\p{Nd}/u;
const RI = '\\u{1F1E6}-\\u{1F1FF}';

/** A decimal digit of any script as 0-9: its distance from the start of its run of digits. */
function asciiDigit(c: string) {
  const cp = c.codePointAt(0) as number;
  let start = cp;
  while (ND.test(String.fromCodePoint(start - 1))) start--;
  return String((cp - start) % 10);
}

/** The text as plain Latin letters and ASCII digits, case kept. */
function toLatin(text: unknown) {
  let s = String(text ?? '');
  s = s.replace(/[’‘`´ʼ′ʹ]/g, "'");
  // ⒜ … ⒵ would become "(a)" under NFKC and split the word.
  s = s.replace(/[⒜-⒵]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x249c + 97));
  // A circled a in front of a plain name is an at sign ('ⓐayse05'); among circled letters it is a letter.
  s = s.replace(/(?<![Ⓐ-ⓩ])[ⓐⒶ](?=[\p{L}\p{N}_])/gu, '@');
  s = s.normalize('NFKC');
  // Two regional indicators on their own are a flag ('🇹🇷'); one alone or three and more are letters
  // ('🇮 🇳 🇸 🇹 🇦', '🇮🇳🇸🇹🇦').
  s = s.replace(new RegExp(`(?<![${RI}])[${RI}]{2}(?![${RI}])`, 'gu'), ' ');
  s = s.replace(/[\u{1F1E6}-\u{1F1FF}\u{1F170}-\u{1F189}\u{1F150}-\u{1F169}]/gu, (c) => {
    const cp = c.codePointAt(0) as number;
    return String.fromCharCode(97 + cp - (cp >= 0x1f1e6 ? 0x1f1e6 : cp >= 0x1f170 ? 0x1f170 : 0x1f150));
  });
  s = s.replace(/(?![0-9])\p{Nd}/gu, asciiDigit);
  s = s.replace(INVISIBLE, '');
  s = s.normalize('NFD').replace(/\p{M}/gu, '');
  // Cyrillic Ze next to a digit is a 3 ('05З2').
  s = s.replace(/(?<=\d)[Зз]|[Зз](?=\d)/g, '3');
  s = s.replace(HOMOGLYPH_RE, (c) => HOMOGLYPHS[c]);
  // Dots: bracketed ('[.]', '{.}'), look-alikes ('。', '•', '·'), and dot emoji between two letters or digits.
  s = s.replace(/[[({<]\s*\.\s*[\])}>]/g, '.').replace(/[。‧·∙⋅・ꞏ•]/g, '.');
  return s.replace(/(?<=[\p{L}\p{N}]\s?)(?:[🔸🔹🔶🔷⚫⚪🔴🔵🟠🟡🟢🟣🟤●○◦⦁⚬])(?=\s?[\p{L}\p{N}])/gu, '.');
}

/** Lowercase normalised text (what the word lists are written in). */
export function normalizeText(text: unknown) {
  return toLatin(text).toLowerCase().replace(/ı/g, 'i');
}

const LEET: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' };

type Token = { t: string; leet: string; skel: string; letters: boolean; single: boolean; sep: string; apos: boolean };

/** Words of the text with the separators before them; `apos` when an apostrophe joined the word ('ig'de'). */
function wordsOf(lower: string): Token[] {
  const s = lower
    .replace(/(?<=[a-z])\$|\$(?=[a-z])/g, 's')
    .replace(/(?<![a-z0-9])[!|](?=[a-z])/g, 'i')
    .replace(/(?<=[a-z])@(?=[a-z])/g, 'a');
  const out: Token[] = [];
  let end = 0;
  for (const m of s.matchAll(/[a-z0-9]+(?:'+[a-z0-9]+)*/g)) {
    const t = m[0].replace(/'/g, '');
    const letters = /[a-z]/.test(t);
    const leet = letters ? t.replace(/[013457]/g, (d) => LEET[d]) : t;
    out.push({ t, leet, skel: leet.replace(/l/g, 'i'), letters, single: /^[a-z]$/.test(t), sep: s.slice(end, m.index), apos: t.length !== m[0].length });
    end = m.index + m[0].length;
  }
  return out;
}

// Letters that look like digits, read as digits inside a number ('0S32', '1Z3', '05Э2').
const LOOKALIKE: Record<string, string> = { o: '0', i: '1', l: '1', z: '2', e: '3', a: '4', s: '5', t: '7', b: '8', g: '9', q: '9' };

/**
 * The lowercase text with letters read as digits where they sit in a number: o/l/i touching digits ('O532
 * l23', '0 5 3 2 l 2'), and one or two look-alike letters between digits ('0S32') in a word that is nearly
 * all digits (not a hex address like '0x742d35cc…'). Same length.
 */
function digitView(lower: string) {
  return lower
    .replace(/[a-z0-9]+/g, (chunk: string) => {
      const few = chunk.replace(/[^a-z]/g, '').length <= 2;
      return chunk.replace(/[a-z]+/g, (w: string, at: number, s: string) => {
        const before = /\d/.test(s[at - 1] ?? '');
        const after = /\d/.test(s[at + w.length] ?? '');
        if (w.length <= 3 && !/[^oli]/.test(w) && (before || after)) return w.replace(/o/g, '0').replace(/[li]/g, '1');
        if (few && before && after && !/[^oilzeastbgq]/.test(w)) return w.replace(/./g, (c) => LOOKALIKE[c]);
        return w;
      });
    })
    .replace(/(?<=\d[ \t.-]{1,3})[oli](?=[ \t.-]{1,3}\d)/g, (c) => (c === 'o' ? '0' : '1'));
}

// --- Compiled rules ----------------------------------------------------------------------------------------

type Keyword = {
  w: string;
  category: WordCategory;
  short: boolean;
  mode: Mode | null;
  split: boolean;
  re: RegExp;
  reSkel: RegExp | null;
  flat: string;
  flatSkel: string | null;
  fuzzy: string | null;
  suffixRe: RegExp;
};
type Compiled = {
  R: ContactRules;
  words: Keyword[];
  byFirst: Map<string, Set<Keyword>>;
  fuzzyByFirst: Map<string, Set<Keyword>>;
  placeTriggers: RegExp;
  ofTriggers: RegExp;
  rivalWords: RegExp;
  rivalTalk: RegExp;
  ordinary: Map<string, RegExp>;
  allowWords: RegExp;
  phrases: { category: WordCategory; re: RegExp }[];
  phoneContext: RegExp;
  bankContext: RegExp;
  accountContext: RegExp;
  accountWeak: RegExp;
  accountPhrase: RegExp;
  amountWords: RegExp;
  userId: RegExp;
  numberWords: Map<string, number>;
  numberJoiners: Set<string>;
  numberPlus: Set<string>;
  ownLinks: RegExp;
  linkTriggers: RegExp;
  domain: RegExp;
  wordyDomain: RegExp;
  wordyAnywhere: RegExp;
  slashDomain: RegExp;
  spacedDomain: RegExp;
  spelledDomain: RegExp;
  emailSpaced: RegExp;
};

let active: ContactRules = DEFAULT_RULES;
const cache = new WeakMap<ContactRules, Compiled>();

/** Live settings: overrides replace whole top-level entries of DEFAULT_RULES. */
export function setRules(overrides: Partial<ContactRules> = {}) {
  active = { ...DEFAULT_RULES, ...overrides };
}
export function resetRules() {
  active = DEFAULT_RULES;
}
export const getRules = () => active;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 'papara' → p+a+p+a+r+a+ ; a doubled letter must stay doubled ('likee' is not 'like'). */
const runs = (w: string) => (w.match(/(.)\1*/g) ?? []).map((r) => (r.length === 1 ? `${esc(r)}+` : `${esc(r[0])}{${r.length},}`)).join('');
const collapse = (s: string) => s.replace(/(.)\1+/g, '$1');
/** w and v sound alike in Turkish spellings ('vatsap', 'votsap', 'wtsap'). */
const fold = (s: string) => s.replace(/w/g, 'v');
const WORD_CATEGORIES = ['iban', 'payment', 'email', 'link', 'social'] as const;
// Longest Turkish suffix kept while letters typed one at a time are put together.
const SUFFIX_ROOM = 8;

function wordTest(list: string[]) {
  const exact = list.filter((w) => w.startsWith('=')).map((w) => esc(w.slice(1)));
  const prefix = list.filter((w) => !w.startsWith('=')).map(esc);
  const parts: string[] = [];
  if (exact.length) parts.push(`^(?:${exact.join('|')})$`);
  if (prefix.length) parts.push(`^(?:${prefix.join('|')})`);
  return parts.length ? new RegExp(parts.join('|')) : /$^/;
}

function compile(R: ContactRules): Compiled {
  let C = cache.get(R);
  if (C) return C;
  const fuzzy = new Set(R.fuzzy);
  const rivals = new Set(R.rivalApps);
  const names = new Set(R.rivalNames);
  const words: Keyword[] = [];
  for (const category of WORD_CATEGORIES) {
    const list = category === 'social' ? [...R.words.social, ...R.rivalApps, ...R.rivalNames] : (R.words[category] ?? []);
    for (const w of list) {
      const short = w.length < R.leetMinLength;
      const suffix = short ? R.shortSuffix : R.suffix;
      const kc = collapse(w);
      words.push({
        w,
        category,
        short,
        mode: rivals.has(w) ? 'rival' : names.has(w) ? 'name' : (R.ambiguous[w] ?? null),
        split: w.length >= R.splitMinLength,
        re: new RegExp(`^(${runs(w)})(${suffix})$`),
        reSkel: short ? null : new RegExp(`^(${runs(w.replace(/l/g, 'i'))})(${suffix})$`),
        flat: kc,
        flatSkel: short ? null : collapse(w.replace(/l/g, 'i')),
        fuzzy: fuzzy.has(w) && kc.length >= R.fuzzyMinLength ? fold(kc) : null,
        suffixRe: new RegExp(`^(?:${suffix})$`),
      });
    }
  }
  // Keywords by the first letter a candidate can start with (as typed, or with l read as i); for typos by the
  // first letter with w read as v, and by the second letter for long names ('nstagram').
  const byFirst = new Map<string, Set<Keyword>>();
  const fuzzyByFirst = new Map<string, Set<Keyword>>();
  const index = (map: Map<string, Set<Keyword>>, ch: string, kw: Keyword) => {
    if (!map.has(ch)) map.set(ch, new Set());
    map.get(ch)?.add(kw);
  };
  for (const kw of words) {
    index(byFirst, kw.w[0], kw);
    if (kw.reSkel) index(byFirst, kw.w[0] === 'l' ? 'i' : kw.w[0], kw);
    if (kw.fuzzy) {
      index(fuzzyByFirst, kw.fuzzy[0], kw);
      if (kw.fuzzy.length >= 8) index(fuzzyByFirst, kw.fuzzy[1], kw);
    }
  }
  const tldsOf = (list: string[]) => list.map(esc).join('|');
  const strongTlds = R.tlds.filter((t) => !R.wordyTlds.includes(t));
  C = {
    R,
    words,
    byFirst,
    fuzzyByFirst,
    placeTriggers: wordTest(R.placeTriggers),
    ofTriggers: wordTest(R.ofTriggers),
    rivalWords: wordTest(R.rivalWords),
    rivalTalk: new RegExp(R.rivalTalk),
    ordinary: new Map(Object.entries(R.ordinary).map(([w, list]): [string, RegExp] => [w, wordTest(list)])),
    allowWords: wordTest(R.allowWords),
    phrases: Object.entries(R.phrases).flatMap(([category, list]) => (list ?? []).map((p) => ({ category: category as WordCategory, re: new RegExp(`(?<![a-z0-9])(?:${p})`) }))),
    // The name must end there: the text's end, a space, its path, a sentence's punctuation or a Turkish suffix.
    ownLinks: new RegExp(`(?<![\\p{L}\\p{N}_.@/:%=&+-])(?:https?://)?(?:www\\.)?(?:${R.ownLinks.map(esc).join('|')})(?=$|[\\s/?#&]|[.,!?;:)\\]"'’…]+(?:\\s|$)|['’]\\p{L})`, 'giu'),
    phoneContext: wordTest(R.phoneContext),
    bankContext: wordTest(R.bankContext),
    accountContext: wordTest(R.accountContext),
    accountWeak: wordTest(R.accountWeak),
    accountPhrase: new RegExp(`(?<![a-z0-9])${R.accountPhrase}`),
    amountWords: wordTest(R.amountWords),
    userId: new RegExp(`^(?:${R.userId.pattern})$`),
    numberWords: new Map(Object.entries(R.numberWords)),
    numberJoiners: new Set(R.numberJoiners),
    numberPlus: new Set(R.numberPlus),
    linkTriggers: wordTest(R.linkTriggers),
    // One character of the name is enough: the rest of it does not change the answer, and the regex stays linear.
    domain: new RegExp(`[a-z0-9-]\\.(?:${tldsOf(strongTlds)})(?![a-z0-9])`),
    wordyDomain: new RegExp(`[a-z0-9-]\\.(?:${tldsOf(R.wordyTlds)})(?:\\s*$|(?=['/:]))`),
    wordyAnywhere: new RegExp(`[a-z0-9-]\\.(?:${tldsOf(R.wordyTlds)})(?![a-z0-9])`),
    slashDomain: new RegExp(`[a-z0-9]\\s*\\.\\s*(?:${tldsOf(R.tlds)})\\s*\\/`),
    spacedDomain: new RegExp(`[a-z0-9]\\s*\\.\\s*(?:${tldsOf(R.spacedTlds)})(?![a-z0-9])`),
    spelledDomain: new RegExp(`(?<![a-z0-9])(?:nokta(?:si)?|dot)[\\s)\\]}>]*(?:${tldsOf(R.spelledTlds)})(?![a-z0-9])`),
    emailSpaced: new RegExp(`[a-z0-9._%+-]\\s*@\\s*[a-z0-9-]+\\s*[.,]\\s*(?:${tldsOf(R.spelledTlds)})(?![a-z0-9])`),
  };
  cache.set(R, C);
  return C;
}

// --- Word detectors ----------------------------------------------------------------------------------------

/** At most one letter wrong, missing or extra, or two neighbours swapped ('instagarm'). */
function closeTo(a: string, b: string) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** A word that reads like a user name: letters with digits ('ayse05'), or dotted or underscored ('ayse.kaya'). */
const nameLike = (t: Token, next: Token | undefined) => (t.letters && /\d/.test(t.t)) || (next !== undefined && /^[._]$/.test(next.sep) && next.letters);

type Hit = { kw: Keyword; start: number; end: number; suffix: string };

/** Does this hit of a channel word count? */
function counts(C: Compiled, hit: Hit, tokens: Token[], appTalk: boolean) {
  const ordinary = C.ordinary.get(hit.kw.w);
  if (ordinary && tokens.some((t, k) => (k < hit.start || k > hit.end) && ordinary.test(t.t))) return false;
  if (!hit.kw.mode) return true;
  const after = tokens.slice(hit.end + 1, hit.end + 4);
  switch (hit.kw.mode) {
    case 'rival':
      return appTalk || after.some((t) => C.rivalWords.test(t.t)) || tokens.slice(Math.max(0, hit.start - 3), hit.start).some((t) => C.rivalWords.test(t.t));
    case 'name':
      return /^(?:uygulamasi|app)/.test(after[0]?.t ?? '');
    case 'place':
      if (appTalk) return true;
      return /^(?:y?[ae]|n?[dt][ae](?:n|ki)?)/.test(hit.suffix) || after.some((t) => C.placeTriggers.test(t.t));
    case 'of':
      if (/^(?:[dt]a(?:n|ki)?)$/.test(hit.suffix)) return true;
      return !/[,!?.…]/.test(after[0]?.sep ?? '') && after.slice(0, 2).some((t) => C.ofTriggers.test(t.t));
    case 'gg':
      return !(hit.start > 0 && tokens[hit.start - 1].t === 'gg');
    case 'named':
      return after.slice(0, 2).some((t, k) => nameLike(t, after[k + 1]));
    default:
      return true;
  }
}

const joinable = (sep: string) => sep.length <= 4 && !/[,:;!?@#]/.test(sep);
const splittable = (sep: string) => /^[\s.-]{1,3}$/.test(sep);
/** Could a keyword still match these letters, or these letters followed by more? */
const prefixOf = (acc: string, flat: string | null) => flat !== null && (flat.startsWith(acc) || (acc.startsWith(flat) && acc.length <= flat.length + SUFFIX_ROOM));

type Candidate = { plain: string; leet: string; skel: string; end: number; kind: 'one' | 'letters' | 'split'; head?: string };
type Match = { kw: Keyword; suffix: string };

/** collapse(a + b) from collapse(a) and b: a run of one letter may go on across the join. */
const collapseOn = (flat: string, b: string) => {
  const cb = b.length > 1 ? collapse(b) : b;
  return flat[flat.length - 1] === cb[0] ? flat + cb.slice(1) : flat + cb;
};
/**
 * Do letters that collapse to flat (flatSkel with l read as i) start with all of one of these keywords? A keyword's
 * pattern collapses to the keyword and then its suffix, so it matches no letters that don't.
 */
const holdsWhole = (near: Set<Keyword>, flat: string, flatSkel: string) => {
  for (const kw of near) if (flat.startsWith(kw.flat) || (kw.flatSkel !== null && flatSkel.startsWith(kw.flatSkel))) return true;
  return false;
};

/** Categories of the channel names in the text. `appTalk`: the talk just before was about another app (checkRival). */
function wordHits(C: Compiled, tokens: Token[], appTalk = false) {
  const found = new Set<WordCategory>();
  const R = C.R;
  const typoAllowed = (t: string) => R.fuzzyAllow.some((w) => t.startsWith(w));
  // Letters typed apart ('s s s …') start a join at every letter, each over the same letters again: what the starts
  // share is worked out once per text (audit, Dec 2026: 1,000 such characters took 30–60 times ordinary text). The
  // findings stay the same.
  const joins = tokens.map((t) => joinable(t.sep));
  // The keywords a word can start: by its first letter as typed, in leetspeak and with l read as i.
  const nearOf = new Map<string, Set<Keyword>>();
  const nearTo = (tok: Token) => {
    const key = tok.t[0] + tok.leet[0] + tok.skel[0];
    let near = nearOf.get(key);
    if (!near) {
      near = new Set([...(C.byFirst.get(tok.t[0]) ?? []), ...(C.byFirst.get(tok.leet[0]) ?? []), ...(C.byFirst.get(tok.skel[0]) ?? [])]);
      nearOf.set(key, near);
    }
    return near;
  };
  // The keywords a candidate matches, with the suffix each leaves: they depend only on its kind and letters (and a
  // split's on where its last piece starts), not on where in the text it is.
  const memo: Record<Candidate['kind'], Map<string, Match[]>> = { one: new Map(), letters: new Map(), split: new Map() };
  const matchesOf = (c: Candidate, near: Set<Keyword>) => {
    const seen = memo[c.kind];
    const key = c.kind === 'split' ? `${(c.head ?? '').length}:${c.plain}` : c.plain;
    let hits = seen.get(key);
    if (hits) return hits;
    hits = [];
    for (const kw of near) {
      if (c.kind === 'split' && (!kw.split || kw.re.test(c.head ?? ''))) continue;
      let m = kw.re.exec(c.plain);
      if (!m && !kw.short) m = kw.re.exec(c.leet) ?? kw.reSkel?.exec(c.skel) ?? null;
      if (m) hits.push({ kw, suffix: m[2] });
    }
    seen.set(key, hits);
    return hits;
  };
  const typoOf = new Map<string, Set<Keyword>>();
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.letters) continue;
    if (!tok.apos && C.allowWords.test(tok.t)) continue;
    const near = nearTo(tok);
    const cands: Candidate[] = [{ plain: tok.t, leet: tok.leet, skel: tok.skel, end: i, kind: 'one' }];
    if (tok.single) {
      // Letters typed one at a time ('i n s t a', 'w.p', 'i_n_s_t_a'), while some keyword can still match.
      // Joined by underscores only from three letters: 'T_T' and 'o_O' are faces.
      let alive = [...near];
      let acc = tok.t;
      let skel = tok.skel;
      // The letters collapsed, carried forward: alive changes only when they do, and until they hold all of some
      // keyword there is no candidate to try.
      let flat = acc;
      let flatSkel = skel;
      let triedFlat: string | null = null;
      let triedSkel: string | null = null;
      let whole = false;
      let under = false;
      for (let j = i + 1; j < tokens.length && j - i < 24 && joins[j]; j++) {
        const t = tokens[j].t;
        // A single letter's skel is the letter with l read as i; a longer piece's would have its digits read too.
        const tSkel = tokens[j].single ? tokens[j].skel : t.replace(/l/g, 'i');
        acc += t;
        skel += tSkel;
        flat = collapseOn(flat, t);
        flatSkel = collapseOn(flatSkel, tSkel);
        under ||= tokens[j].sep.includes('_');
        if (flat !== triedFlat || flatSkel !== triedSkel) {
          triedFlat = flat;
          triedSkel = flatSkel;
          alive = alive.filter((kw) => !found.has(kw.category) && (prefixOf(flat, kw.flat) || prefixOf(flatSkel, kw.flatSkel)));
          whole = holdsWhole(near, flat, flatSkel);
        }
        if (!alive.length) break;
        if (whole && (!under || acc.length >= 3)) cands.push({ plain: acc, leet: acc, skel, end: j, kind: 'letters' });
        if (!tokens[j].single) break;
      }
    }
    for (let j = i + 1, prev = cands[0]; j < tokens.length && j <= i + 2 && tokens[j].letters && splittable(tokens[j].sep); j++) {
      const t = tokens[j];
      prev = { plain: prev.plain + t.t, leet: prev.leet + t.leet, skel: prev.skel + t.skel, head: prev.plain, end: j, kind: 'split' };
      cands.push(prev);
    }
    for (const c of cands) {
      for (const { kw, suffix } of matchesOf(c, near)) {
        if (!found.has(kw.category) && counts(C, { kw, start: i, end: c.end, suffix }, tokens, appTalk)) found.add(kw.category);
      }
    }
    // One typo away, one word only.
    if (typoAllowed(tok.t)) continue;
    const views = [...new Set([fold(collapse(tok.t)), fold(collapse(tok.leet))])];
    const typoKey = views.join(' ');
    let typoNear = typoOf.get(typoKey);
    if (!typoNear) {
      typoNear = new Set(views.flatMap((v) => [...(C.fuzzyByFirst.get(v[0]) ?? [])]));
      typoOf.set(typoKey, typoNear);
    }
    for (const kw of typoNear) {
      const target = kw.fuzzy;
      if (!target || found.has(kw.category)) continue;
      for (const v of views) {
        if (v[0] !== target[0] && !(target.length >= 8 && v[0] === target[1])) continue;
        let suffix: string | null = null;
        for (let p = target.length - 1; p <= target.length + 1 && suffix === null; p++) {
          if (p > v.length) break;
          if (closeTo(v.slice(0, p), target) && kw.suffixRe.test(v.slice(p))) suffix = v.slice(p);
        }
        if (suffix !== null && counts(C, { kw, start: i, end: i, suffix }, tokens, appTalk)) {
          found.add(kw.category);
          break;
        }
      }
    }
  }
  return found;
}

// --- Numbers -----------------------------------------------------------------------------------------------

/** A word made only of number words ('yirmi', 'beşyüzotuziki') as their values, else null. */
function numberWordsOf(C: Compiled, w: string): number[] | null {
  const direct = C.numberWords.get(w);
  if (direct !== undefined) return [direct];
  if (w.length < 5 || w.length > 80) return null;
  // Split into number words (first fit with memo; the words share no awkward prefixes).
  const memo = new Map<number, number[] | null>();
  const go = (at: number): number[] | null => {
    if (at === w.length) return [];
    if (memo.has(at)) return memo.get(at) ?? null;
    let out: number[] | null = null;
    for (const [word, v] of C.numberWords) {
      if (w.startsWith(word, at)) {
        const rest = go(at + word.length);
        if (rest) {
          out = [v, ...rest];
          break;
        }
      }
    }
    memo.set(at, out);
    return out;
  };
  return go(0);
}

const UNITS = [
  /(?<![\d.])(?:0?[1-9]|[12]\d|3[01])\.(?:0?[1-9]|1[0-2])\.(?:\d{4}|\d{2})(?![.,]?\d)/g, // 05.11.2026
  /(?<![\d/])(?:0?[1-9]|[12]\d|3[01])\/(?:0?[1-9]|1[0-2])\/(?:\d{4}|\d{2})(?!\/?\d)/g, // 05/11/2026, 1/1/2027
  /(?<![\d-])(?:19|20)\d{2}-(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\d|3[01])(?!-?\d)/g, // 2026-11-05
  /(?<![\d-])(?:0?[1-9]|[12]\d|3[01])-(?:0?[1-9]|1[0-2])-(?:19|20)\d{2}(?!-?\d)/g, // 05-11-2026
  /(?<![\d.,])\d{1,3}(?:\.\d{3})+(?:,\d+)?(?![.,]?\d)/g, // 1.000.000, 1.299,90
  /(?<![\d.,])\d+,\d+(?![.,]?\d)/g, // 1,5  99,99
  // Short ones only when no other number is next to them: '0532 123 12.34' stays a phone number.
  /(?<!\d[\s.:()/-]{0,3})(?:[01]?\d|2[0-3])[.:][0-5]\d(?![\s.:,()/-]*\d)/g, // 21.30, 21:30
  /(?<!\d[\s.()/-]{0,3})(?:0?[1-9]|[12]\d|3[01])\.(?:0?[1-9]|1[0-2])(?![\s.,()/-]*\d)/g, // 14.02
];
// A private-use character (U+E000) stands in for each character of an amount, date, time or IBAN, so the
// text keeps its length and the positions found in it stay right.
const UNIT = '\uE000';
// A list of times, each later than the one before ('18:00 / 21:00 / 23:00', '14.00-16.30'), with no other
// number next to it.
const TIME = '(?:[01]?\\d|2[0-3])[:.][0-5]\\d';
const TIME_LIST = new RegExp(`(?<!\\d[\\s.:()/-]{0,3})${TIME}(?:[\\s/,;|-]{1,5}${TIME})+(?![\\s.:,()/-]*\\d)`, 'g');
const minutes = (m: string) => [...m.matchAll(/(\d+)[:.](\d+)/g)].map((x) => Number(x[1]) * 60 + Number(x[2]));
const timeList = (m: string) => minutes(m).every((v, k, all) => k === 0 || v > all[k - 1]);

/** One piece of a run of numbers: digits as typed, a number word's value, or a comma. */
type Item = { d?: string; plus?: boolean; w?: number; comma?: boolean };
/** A digit group of a run; `word` when it was written in words. */
type Group = { d: string; word?: boolean; plus?: boolean };
/** The digit groups of one number; `amount` when an amount word or a currency sign goes with it. */
type Run = Group[] & { amount: boolean };

/**
 * Runs of numbers: groups of digits as typed, joined by spaces, punctuation, emoji, joining words ('ve',
 * 'sonra', 'tire') and the like, and broken by other words, by '=' and by amounts, dates and times. Number words
 * become numbers ('beş yüz otuz iki' → 532). A run followed by an amount word or next to a currency sign is
 * an amount ('150000 TL'). Two long numbers side by side are two runs.
 */
function numberRuns(C: Compiled, view: string): Run[] {
  let s = view.replace(TIME_LIST, (m) => (timeList(m) ? UNIT.repeat(m.length) : m));
  for (const re of UNITS) s = s.replace(re, (m) => UNIT.repeat(m.length));
  const out: Run[] = [];
  let run: Item[] = [];
  let plus = false;
  let amount = false;
  const close = (after = '') => {
    if (run.length) {
      const groups = groupsOf(run);
      if (groups.length) out.push(Object.assign(groups, { amount: amount || C.amountWords.test(after) }));
    }
    run = [];
    plus = false;
    amount = false;
  };
  for (const m of s.matchAll(/(\d+)|([a-z]+)|(\s+)|([^])/gu)) {
    if (m[1]) {
      const last = run[run.length - 1];
      if (last?.d !== undefined && last.d.length >= C.R.wholeDigits && m[1].length >= C.R.wholeDigits) {
        const was: boolean = amount;
        close();
        amount = was;
      }
      run.push({ d: m[1], plus });
      plus = false;
    } else if (m[2]) {
      const w = m[2];
      const values = numberWordsOf(C, w);
      if (values) {
        for (const v of values) {
          run.push({ w: v, plus });
          plus = false;
        }
      } else if (C.numberPlus.has(w) && !run.length) plus = true; // 'artı doksan …'
      else if (!run.length || !(C.numberJoiners.has(w) || C.numberPlus.has(w))) close(w);
    } else if (m[4]) {
      const ch = m[4];
      if (ch === ',') run.push({ comma: true });
      else if (ch === '+') {
        // A plus sign starts a number ('+49 151 …'); between two numbers it joins them.
        if (/^\s?\d/.test(s.slice(m.index + 1, m.index + 3)) && !/\d\s?$/.test(s.slice(Math.max(0, m.index - 2), m.index))) plus = true;
      } else if (/[₺$€£]/.test(ch)) amount = true;
      else if (ch === '=' || /\p{L}/u.test(ch)) close(); // '500 + 500 = 1000' is a sum
    }
  }
  close();
  return out;
}

type Chunk = { h: number; t: number; u: number; hasH?: boolean; hasT?: boolean; hasU?: boolean; plus?: boolean };

/** Items of one run as digit groups; number words are read hundreds, tens, units ('yüz yirmi üç' → 123). */
function groupsOf(items: Item[]): Group[] {
  const out: Group[] = [];
  let cur = null as Chunk | null;
  const flush = () => {
    if (cur) out.push({ d: String(cur.h + cur.t + cur.u), word: true, plus: cur.plus });
    cur = null;
  };
  for (const x of items) {
    if (x.comma) {
      flush();
      continue;
    }
    if (x.d !== undefined) {
      // 'yüz 23', '5 yüz 32': digits right after yüz fill the chunk
      if (cur && cur.hasH && !cur.hasT && !cur.hasU && x.d.length <= 2 && !x.plus) {
        cur.t = Number(x.d);
        cur.hasT = cur.hasU = true;
        flush();
      } else {
        flush();
        out.push({ d: x.d, plus: x.plus });
      }
      continue;
    }
    const v = x.w as number;
    if (v === 0) {
      flush();
      out.push({ d: '0', word: true, plus: x.plus });
    } else if (v === 100) {
      const prev = out[out.length - 1];
      if (cur && cur.hasU) {
        // The unit before yüz is its multiplier: 'beş yüz' → 500, and 'doksan beş yüz otuz iki' → 90 532
        // (a number is read out in pieces: 'doksan, beş yüz otuz iki').
        const hundreds = cur.u * 100;
        if (cur.hasH || cur.hasT) {
          cur.u = 0;
          cur.hasU = false;
          flush();
          cur = { h: hundreds, t: 0, u: 0, hasH: true };
        } else {
          cur.h = hundreds;
          cur.u = 0;
          cur.hasU = false;
          cur.hasH = true;
        }
      } else if (!cur && prev && !prev.word && !prev.plus && /^[1-9]$/.test(prev.d)) {
        out.pop();
        cur = { h: Number(prev.d) * 100, t: 0, u: 0, hasH: true };
      } else {
        flush();
        cur = { h: 100, t: 0, u: 0, hasH: true, plus: x.plus };
      }
    } else if (v >= 10) {
      if (!cur || cur.hasT || cur.hasU) {
        flush();
        cur = { h: 0, t: 0, u: 0, plus: x.plus };
      }
      cur.t = v;
      cur.hasT = true;
    } else {
      if (!cur || cur.hasU) {
        flush();
        cur = { h: 0, t: 0, u: 0, plus: x.plus };
      }
      cur.u = v;
      cur.hasU = true;
    }
  }
  flush();
  return out;
}

/** A round amount: up to three digits and then zeros (50, 250, 1000, 150000). */
const roundAmount = (d: string) => /^[1-9]\d{0,2}0+$/.test(d);

/**
 * Round amounts (or single digits) going up or down ('50 100 250 500 1000 jeton', '5, 10, 20, 50, 100'): a
 * list, not one number.
 */
function amountList(groups: Group[]) {
  if (groups.length < 2 || !groups.every((g) => /^[1-9]$/.test(g.d) || roundAmount(g.d))) return false;
  const v = groups.map((g) => Number(g.d));
  return v.every((x, k) => k === 0 || x > v[k - 1]) || v.every((x, k) => k === 0 || x < v[k - 1]);
}

/** Counting (1 2 3, 10 9 8, 5 10 15), one number repeated (99 99 99) or a list of amounts: not a phone or account number. */
function patterned(groups: Group[]) {
  if (groups.length < 2) return false;
  if (groups.every((g) => g.d === groups[0].d) || amountList(groups)) return true;
  if (groups.length < 3) return false;
  const v = groups.map((g) => Number(g.d));
  const step = v[1] - v[0];
  return step !== 0 && v.every((x, k) => k === 0 || x - v[k - 1] === step);
}

/** A Turkish mobile number (05xx xxx xx xx) with a digit or two put around it ('1 05321234567'), or backwards. */
function hiddenMobile(s: string) {
  const mobile = (x: string) => /^5[0-5]\d{8}$/.test(x) && new Set(x).size >= 4;
  if (s.length === 11 && s.endsWith('0') && mobile([...s.slice(0, 10)].reverse().join(''))) return true; // 76543212350
  if (s.length === 12 || s.length === 13) {
    for (let k = 0; k + 11 <= s.length; k++) if (s[k] === '0' && mobile(s.slice(k + 1, k + 11))) return true;
  }
  return false;
}

/** The in-app user ID ('ID'm 10100042'); one that hides a mobile number only if it is a real one. */
function isUserId(C: Compiled, s: string) {
  if (!C.userId.test(s)) return false;
  const { from, step } = C.R.userId;
  return !hiddenMobile(s) || (Number(s) - from) % step === 0;
}

function phoneIn(C: Compiled, runs: Run[], ctx: { phone: boolean; bank: boolean }) {
  for (const g of runs) {
    for (let i = 0; i < g.length; i++) {
      let s = '';
      for (let j = i; j < g.length; j++) {
        s += g[j].d;
        if (s.length > 16) break;
        if (s.length < 8) continue;
        const phone =
          /^5\d{9}$/.test(s) || // 532 123 45 67
          /^0[1-9]\d{8,10}$/.test(s) || // 0532 123 45 67, 0212 …, 07911 123456
          /^90[2-58]\d{9}$/.test(s) || // 90 532 …
          /^00[1-9]\d{7,13}$/.test(s) || // 0090 …, 0049 …
          (g[i].plus && /^[1-9]\d{7,14}$/.test(s)) || // +49 151 …
          (ctx.phone && !ctx.bank && /^[1-9]\d{9,12}$/.test(s)) || // 415-555-0132 numaram
          hiddenMobile(s); // 105321234567, 76543212350
        if (!phone) continue;
        if (i === j && !g[i].plus && isUserId(C, s)) continue;
        if (/^[1-9]\d?0{6,}$/.test(s)) continue; // round amount
        if (patterned(g.slice(i, j + 1))) continue;
        return true;
      }
    }
  }
  return false;
}

/** Card and bank account numbers: very long numbers, and account-length ones next to a bank word. */
function accountIn(C: Compiled, runs: Run[], strong: boolean, weak: boolean) {
  const R = C.R;
  for (const g of runs) {
    const s = g.map((x) => x.d).join('');
    if (g.length === 1 && (isUserId(C, s) || roundAmount(s))) continue;
    if (s.length >= R.longDigits && !patterned(g)) return true;
    if (g.amount || amountList(g)) continue;
    if ((strong && s.length >= R.accountDigits) || (weak && s.length >= R.accountWeakDigits)) return true;
  }
  return false;
}

/** IBANs: TR + 24 digits; other countries by length and checksum. Spans in the text. */
function ibanSpans(R: ContactRules, lower: string, dview: string) {
  const spans: [number, number][] = [];
  const sep = /[\s\p{P}\p{S}]/u;
  for (const m of dview.matchAll(/(?<![a-z0-9])tr[\s\p{P}\p{S}]*(?=\d)/gu)) {
    let k = m.index + m[0].length;
    let digits = 0;
    let end = k;
    while (k < dview.length && digits < 24) {
      if (/\d/.test(dview[k])) {
        digits++;
        end = k + 1;
      } else if (!sep.test(dview[k])) break;
      k++;
    }
    if (digits === 24) spans.push([m.index, end]);
  }
  for (const m of lower.matchAll(/(?<![a-z0-9])([a-z]{2})(\d{2})/g)) {
    const cc = m[1].toUpperCase();
    const len = R.ibanLengths[cc];
    if (!len) continue;
    let k = m.index + 4;
    let bban = '';
    let end = k;
    while (k < lower.length && bban.length < len - 4) {
      if (/[a-z0-9]/.test(lower[k])) {
        bban += lower[k];
        end = k + 1;
      } else if (!sep.test(lower[k]) || sep.test(lower[k - 1])) break;
      k++;
    }
    if (bban.length !== len - 4) continue;
    let r = 0;
    for (const ch of bban + m[1] + m[2]) for (const d of /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 87)) r = (r * 10 + Number(d)) % 97;
    if (r === 1) spans.push([m.index, end]);
  }
  return spans;
}

// --- Other detectors ---------------------------------------------------------------------------------------

function paymentIn(cased: string, lower: string) {
  if (/(?<![a-z0-9])(?:trc|erc|bep)[\s-]?20(?!\d)/.test(lower)) return true;
  if (/(?<![0-9a-z])0x[0-9a-f]{40}(?![0-9a-z])/i.test(cased)) return true; // Ethereum and the like
  if (/(?<![0-9a-z])(?:bc1|ltc1|tb1)[ac-hj-np-z02-9]{20,90}(?![0-9a-z])/i.test(cased)) return true; // bech32
  for (const m of cased.matchAll(/(?<![\p{L}\p{N}])[1-9A-HJ-NP-Za-km-z]{25,44}(?![\p{L}\p{N}])/gu)) {
    if (/\d/.test(m[0]) && /[A-Z]/.test(m[0]) && /[a-z]/.test(m[0])) return true; // base58 (Bitcoin, Tron, Solana …)
  }
  return false;
}

function emailIn(C: Compiled, lower: string) {
  return (
    /[a-z0-9._%+-]@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/.test(lower) ||
    /(?<![a-z0-9._%+-])[a-z0-9._%+-]{3,}@[a-z0-9-]{3,}/.test(lower) || // ayse05@ornek, no TLD
    C.emailSpaced.test(lower) ||
    /[a-z0-9]\s*[[({]\s*(?:at|et)\s*[\])}]\s*[a-z0-9]/.test(lower) || // ayse (at) sirket
    /[a-z0-9]\s+et\s+isareti\s+[a-z0-9]/.test(lower)
  );
}

function linkIn(C: Compiled, lower: string, tokens: Token[]) {
  const tight = lower.replace(/\s+/g, '');
  if (/(?<!h)(?:h+t+p+s?|hxxps?|ftp):\/\//.test(tight)) return true;
  // Also read with letters typed one at a time put back together: 'w w w . o r n e k . c o m'.
  const squeezed = lower.replace(/(?<![a-z0-9])[a-z0-9](?:(?:\s+|\s*\.\s*)[a-z0-9](?![a-z0-9])){2,}/g, (m) => m.replace(/\s+/g, ''));
  const linkWord = tokens.some((t) => C.linkTriggers.test(t.t));
  return [...new Set([lower, squeezed])].some(
    (v) =>
      /(?<![a-z0-9])www(?![a-z0-9])/.test(v) ||
      C.domain.test(v) ||
      C.wordyDomain.test(v) ||
      (linkWord && C.wordyAnywhere.test(v)) ||
      C.slashDomain.test(v) ||
      C.spacedDomain.test(v) ||
      C.spelledDomain.test(v),
  );
}

// The app has no @mentions, so any @name is a handle; '@_@' is a face.
function handleIn(lower: string) {
  if (/(?<![a-z0-9._%+-])@\s*[a-z0-9_.]*[a-z]/.test(lower)) return true; // @ayse, @  ayse
  if (/(?<![a-z0-9])[[({]\s*(?:at|et)\s*[\])}]\s*[a-z0-9_.]*[a-z]/.test(lower)) return true; // (at)ayse05
  if (/(?<![a-z])(?:kuyruklu\s*a|et\s*isareti)\s+[a-z0-9_.]*[a-z]/.test(lower)) return true; // kuyruklu a ayse05
  for (const m of lower.matchAll(/(?<![a-z0-9._%+-])([a-z0-9_.]{3,})\s?@(?![a-z0-9_.])/g)) if (/[a-z]/.test(m[1])) return true; // ayse05@
  return false;
}

// --- Entry points ------------------------------------------------------------------------------------------

const OK: ContactVerdict = Object.freeze({ ok: true });
const refused = (category: ContactCategory): ContactVerdict => ({ ok: false, category });

/** Whether `text` may be shown to other people; if not, the kind of contact detail it carries. */
/** The text without our own addresses (DEFAULT_RULES.ownLinks), which are no contact detail and need no warning (lib/safety). */
export const withoutOwnLinks = (text: unknown, rules: ContactRules = active) => String(text ?? '').replace(compile(rules).ownLinks, ' ');

/** `allowPhone`: a phone number passes (a Coins Bank account's private messages, the server's same rule). */
export function checkText(text: unknown, rules: ContactRules = active, { allowPhone = false }: { allowPhone?: boolean } = {}): ContactVerdict {
  const C = compile(rules);
  const cased = toLatin(withoutOwnLinks(text, rules));
  const lower = cased.toLowerCase().replace(/ı/g, 'i');
  if (!/[a-z0-9@]/.test(lower)) return OK;
  const tokens = wordsOf(lower);
  const has = (re: RegExp) => tokens.some((t) => re.test(t.t));
  const dview = digitView(lower);
  const spans = ibanSpans(C.R, lower, dview);
  let masked = dview;
  for (const [a, b] of spans) masked = masked.slice(0, a) + UNIT.repeat(b - a) + masked.slice(b);
  const runs = numberRuns(C, masked);
  const phone = phoneIn(C, runs, { phone: has(C.phoneContext), bank: has(C.bankContext) });
  if (phone && !allowPhone) return refused('phone');
  if (spans.length || (!phone && accountIn(C, runs, has(C.accountContext) || C.accountPhrase.test(lower), has(C.accountWeak)))) return refused('iban');
  const words = wordHits(C, tokens);
  for (const p of C.phrases) if (p.re.test(lower)) words.add(p.category);
  if (words.has('iban')) return refused('iban');
  if (words.has('payment') || paymentIn(cased, lower)) return refused('payment');
  if (words.has('email') || emailIn(C, lower)) return refused('email');
  if (words.has('link') || linkIn(C, lower, tokens)) return refused('link');
  if (handleIn(lower)) return refused('handle');
  if (words.has('social')) return refused('social');
  return OK;
}

/** A short message of digits, number words and punctuation only ('0532', 'yüz yirmi üç', 'TR33 0006 1005', '45 ve'). */
export function isNumberOnly(text: unknown, rules: ContactRules = active) {
  const C = compile(rules);
  const raw = String(text ?? '').trim();
  if (!raw || raw.length > C.R.sequence.maxChars) return false;
  const v = digitView(normalizeText(raw)).trim().replace(/^[a-z]{2}(?=\d{2}(?:[^a-z0-9]|$))/, '');
  let any = false;
  for (const m of v.matchAll(/[a-z]+|\d+|\S/gu)) {
    const x = m[0];
    if (/^\d/.test(x)) any = true;
    else if (/^[a-z]/.test(x)) {
      if (numberWordsOf(C, x)) any = true;
      else if (!C.numberJoiners.has(x) && !C.numberPlus.has(x)) return false;
    } else if (!/[\p{P}\p{S}]/u.test(x)) return false;
  }
  return any;
}

/**
 * A number typed over several messages ('0532', '123', '45', '67'). `previous` are the sender's earlier
 * messages in the same conversation within the window, oldest first; only the trailing run of number-only
 * messages is read together with `current`. Messages with words in them are checked on their own.
 */
export function checkSequence(previous: readonly string[], current: string, rules: ContactRules = active): ContactVerdict {
  const C = compile(rules);
  if (!isNumberOnly(current, rules)) return OK;
  const streak: string[] = [];
  for (let k = previous.length - 1; k >= 0 && streak.length < C.R.sequence.maxMessages - 1; k--) {
    if (!isNumberOnly(previous[k], rules)) break;
    streak.unshift(previous[k]);
  }
  if (!streak.length) return OK;
  return checkText([...streak, current].join(' '), rules);
}

/**
 * Another app's name sent on its own after the talk turned to another app ('Başka bir yer kullanmak ister misin' …
 * 'Uygulama' … 'Zili'; owners, 19 Dec 2026). `previous` are the lines of the same conversation just before it, either
 * side's; `current` counts only when it is a few words (rivalMaxWords). 'Zili çaldı' and a lone 'Zili' pass.
 * `previous` null: whether the answer depends on the lines before (so the caller need not read them otherwise).
 */
export function checkRival(previous: readonly string[] | null, current: unknown, rules: ContactRules = active): ContactVerdict {
  const C = compile(rules);
  const tokens = wordsOf(normalizeText(current));
  if (!tokens.length || tokens.length > C.R.rivalMaxWords || !wordHits(C, tokens, true).has('social')) return OK;
  if (previous && !previous.some((p) => C.rivalTalk.test(normalizeText(p)))) return OK;
  return refused('social');
}

// --- App side ----------------------------------------------------------------------------------------------
// Not in the server module: what a screen calls before it sends, and how it reads the server's refusal.

/**
 * Where a refusal happened, named like the server's places (core.mjs assertClean): 'dm', 'profile.name',
 * 'room.title', 'room.chat', 'moment.post', 'group.aile' …
 */
export type ContactRefusal = {
  category: ContactCategory;
  place: string;
  at: number;
  /** The refused text (a number typed in parts: the parts, one a line); the server keeps its first 500 characters. */
  text: string;
  /** In a room's chat, the room's id (thread 'room:<id>'). */
  room?: string;
  /** In a private chat, whom it was written to (thread 'dm:<id>', this phone's id): the panel's "Kime". */
  to?: string;
};
/** The room or the other person a chat thread is ('room:<id>', 'dm:<id>'), for the refusal's count. */
const threadOf = (thread: string): { room?: string; to?: string } => {
  if (thread.startsWith('room:') && thread.length > 5) return { room: thread.slice(5) };
  return thread.startsWith('dm:') && thread.length > 3 ? { to: thread.slice(3) } : {};
};
const refusalListeners = new Set<(r: ContactRefusal) => void>();
/** A new refusal: the server's word on the last one no longer applies, its answer to this one comes next. */
const announce = (note: ContactRefusal) => {
  noteContactStrike(null);
  refusalListeners.forEach((l) => l(note));
};

/**
 * Hears every refusal the app makes on its own (category, place, time, the refused text and the room), to send
 * the count to the moderators. Returns the unsubscribe.
 */
export function onContactRefusal(listener: (r: ContactRefusal) => void) {
  refusalListeners.add(listener);
  return () => {
    refusalListeners.delete(listener);
  };
}

/** SWEAR_MESSAGE for a text that swears (lib/swear-filter), else null. Not counted: the last refusal's warning goes. */
function swearRefusal(text: string): string | null {
  if (checkSwear(text)) return null;
  noteContactStrike(null);
  return SWEAR_MESSAGE;
}

/**
 * What a screen calls before it sends or saves text other people will see: CONTACT_MESSAGE when one of
 * `texts` must not go out (the screen keeps the text and shows it), SWEAR_MESSAGE when one swears, else null.
 * A contact refusal is counted at `place`.
 */
export function contactRefusal(texts: string | readonly (string | null | undefined)[], place: string): string | null {
  for (const t of typeof texts === 'string' ? [texts] : texts) {
    if (!t) continue;
    const r = checkText(t);
    if (r.ok) {
      const swear = swearRefusal(t);
      if (swear) return swear;
      continue;
    }
    announce({ category: r.category, place, at: Date.now(), text: t });
    return CONTACT_MESSAGE;
  }
  return null;
}

/**
 * contactRefusal for a field that is checked when editing ends and has no save button (the agency description):
 * leaving it again with the same refused text shows the note again but counts no new refusal, since nothing new
 * was tried and every count brings the automatic mute nearer. A changed text is checked and counted as usual.
 * One per field: `const [check] = useState(fieldRefusal)`.
 */
export function fieldRefusal() {
  let counted: string | null = null;
  return (text: string, place: string): string | null => {
    if (text && text === counted) return checkText(text).ok ? swearRefusal(text) : CONTACT_MESSAGE;
    const refusal = contactRefusal(text, place);
    counted = refusal ? text : null;
    return refusal;
  };
}

// What this phone sent lately, per conversation, for a number typed over several short messages ('0532',
// '123', '45', '67'). Kept in memory only and dropped after the window; the server checks DMs again with
// what it stored, and for room and group chats this is the only check.
const sentLately = new Map<string, { text: string; at: number }[]>();

function lately(thread: string, now: number) {
  const { windowSeconds, maxMessages } = active.sequence;
  const list = (sentLately.get(thread) ?? []).filter((m) => now - m.at <= windowSeconds * 1000).slice(-(maxMessages - 1));
  if (list.length) sentLately.set(thread, list);
  else sentLately.delete(thread);
  return list;
}

/**
 * contactRefusal for a chat message, also reading it together with the number-only messages sent just before
 * it in the same `thread` ('dm:<user id>', 'room:<room id>' …). Call noteSent once the message went out.
 */
export function messageRefusal(thread: string, text: string, place: string, now = Date.now(), allowPhone = false): string | null {
  if (allowPhone) {
    // A Coins Bank account: a phone number passes, and so does one typed over several messages.
    const r = checkText(text, active, { allowPhone: true });
    if (r.ok) return swearRefusal(text);
    announce({ category: r.category, place, at: now, text, ...threadOf(thread) });
    return CONTACT_MESSAGE;
  }
  const own = checkText(text);
  if (!own.ok) {
    announce({ category: own.category, place, at: now, text, ...threadOf(thread) });
    return CONTACT_MESSAGE;
  }
  const before = lately(thread, now).map((m) => m.text);
  const number = checkSequence(before, text);
  const r = number.ok ? checkRival(before, text) : number;
  if (r.ok) return swearRefusal(text);
  announce({ category: r.category, place: `${place}.sequence`, at: now, text: [...before, text].join('\n'), ...threadOf(thread) });
  return CONTACT_MESSAGE;
}

/** Remembers a message that went out in `thread`, for messageRefusal. */
export function noteSent(thread: string, text: string, now = Date.now()) {
  sentLately.set(thread, [...lately(thread, now), { text, at: now }]);
}

// The automatic mute (server/api/sanctions.mjs contactStrike): 5 refusals in an hour, the server's and this
// phone's alike, and the person can't send messages (DMs and room chat) for an hour. The server's answer to a
// refusal says how many tries are left once one or two are, or that this one started the mute; it is kept until
// the next refusal so the note under the input (components/contact-note) can say it.

/** The automatic mute's reason (migration 018): its banner also shows the reason text. */
export const CONTACT_MUTE_REASON = 'contact_sharing';

/** What the server answers about a refusal: a 400 contact_blocked body, or POST /api/contact/refusals. */
export type ContactStrike = { strikesLeft?: number; muteMinutes?: number; muted?: boolean; until?: string; sanction?: SanctionView; serverNow?: string };
let strike: ContactStrike | null = null;
const strikeListeners = new Set<(s: ContactStrike | null) => void>();

/** The server's word on the latest refusal, or null (none yet, nothing to warn about, or a new refusal is on its way). */
export const getContactStrike = () => strike;

/** Hears each change of getContactStrike (the sanctions store shows a mute that started at once). Returns the unsubscribe. */
export function onContactStrike(listener: (s: ContactStrike | null) => void) {
  strikeListeners.add(listener);
  return () => {
    strikeListeners.delete(listener);
  };
}

/** Keeps what the server said about a refusal; anything without tries left or a mute clears it. */
export function noteContactStrike(answer: ContactStrike | null | undefined) {
  const { strikesLeft, muteMinutes, muted, until, sanction, serverNow } = answer ?? {};
  const next = muted || (strikesLeft ?? 0) > 0 ? { strikesLeft, muteMinutes, muted, until, sanction, serverNow } : null;
  if (!next && !strike) return;
  strike = next;
  strikeListeners.forEach((l) => l(next));
}

/** A length of time in words: '45 dakika', '1 saat', '1 saat 30 dakika', '2 gün'. */
export function durationWords(minutes: number) {
  const m = Math.max(1, Math.ceil(minutes));
  if (m < 60) return `${m} dakika`;
  if (m % 1440 === 0) return `${m / 1440} gün`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} saat ${m % 60} dakika` : `${h} saat`;
}

/**
 * The warning under a refusal: tries left (only the last two are told), or how long messages are off once the
 * mute began. `now` is the server's clock (lib/sanction-time serverNow); null when there is nothing to say.
 */
export function strikeWarning(s: ContactStrike | null | undefined, now = Date.now()): string | null {
  if (!s) return null;
  if (s.muted) {
    const left = s.until ? (Date.parse(s.until) - now) / 60_000 : (s.muteMinutes ?? 0);
    return left > 0 ? `Art arda denediğin için ${durationWords(left)} mesaj yazamazsın.` : null;
  }
  const length = durationWords(s.muteMinutes ?? 60);
  if (s.strikesLeft === 1) return `Bir kez daha denersen ${length} mesaj yazamazsın.`;
  if (s.strikesLeft === 2) return `2 deneme hakkın kaldı; sonra ${length} mesaj yazamazsın.`;
  return null;
}

/** Title of the alert for a failed save: CONTACT_TITLE when the server refused contact details, else `fallback`. */
export const refusalTitle = (e: unknown, fallback: string) => (isContactBlocked(e) ? CONTACT_TITLE : fallback);

/** A username is read with its dots and underscores as spaces ('insta_ayse', 'ayse.05321234567'), as on the server. */
export const usernameText = (username: string) => username.trim().toLowerCase().replace(/[._]+/g, ' ');

/**
 * A server refusal for contact details (400 { error, code: 'contact_blocked', category, field? }). Its message
 * is already the friendly one, so screens show `e.message` as it is. Duck-typed on lib/api's ApiError so this
 * module stays free of network code.
 */
export function isContactBlocked(e: unknown): e is Error & { status: number; data: { code: 'contact_blocked'; category?: ContactCategory; field?: string } } {
  return e instanceof Error && (e as { data?: { code?: unknown } }).data?.code === 'contact_blocked';
}
