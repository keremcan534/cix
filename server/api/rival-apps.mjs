// Rakip uygulamalar (owners, 28 Dec 2026: "rakip uygulamaların isimleri geçince de bilgi gelsin … sektördeki tüm
// uygulamaları yaz"): the names of the other voice room, live stream, video chat and dating apps, and which of them a
// text names. A warning for staff comes from it (ad-reports.mjs rivalAlert); refusing a text stays the contact filter's
// (contact-filter.mjs, which holds these names too). Pure, so a test can read it without the server.
//
// RIVAL_APPS is the default of Canlı ayarlar › Rakip uygulamalar (live-registry.mjs rival_apps): the owners read, add
// and remove names there. A name with a star is also an everyday word or a person's name (Lama, Tango, Layla): it counts
// only beside an app word ("lama uygulaması", "omega indir"), so ordinary talk brings no warning.
import { DEFAULT_RULES, namesIn, normalizeText } from './contact-filter.mjs';

// The stores' searches in Turkey (Google Play and App Store, 28 Dec 2026), the BTK lists of 2025-26 and the filter's own.
export const RIVAL_APPS = [
  // Voice rooms and parties
  'Sugo, Yalla*, Hago, SoulChill, SoulStar, Lama*, Yoho*, Yoyo*, Hiya*, Layla*, Falla*, Viya*, Voya*, Ume*, Saada*, Amar*, Zili*, Xena*, Laika*, Yula*, Mory*',
  'Yaahlan, Ahlan*, Wyak, Witok, PotaLive, ZaffaLive, Haza*, Haco*, Hapi*, Maza*, Taka*, Tada*, Tala*, Tala Party, Tami*, Tana*, Funni*, FunUp, Hoby*',
  '4Fun, 4Party, TopTop*, WePlay*, WeJoy, WeParty, PartyYou*, Party Star*, PartyHero, YouStar*, HiParty, HaloParty, YoParti, AloParty, VParty, VoxParty, Yono Party, OlaParty, GameParty*',
  'Oichat, LohaChat, FofoChat, TanChat, BunChat, SaraChat, YuvaChat, HiChat*, HiCat*, KKChat, Beela Chat, WeChill, Voolaa, Voxie, Vova*, Ukaz*, Shahla*, Nahki*, Sadiq*, Azal*',
  'Yoki*, Yoomi*, Sohi*, Dobi*, Mollo*, Ezzo*, Junko*, Yayya*, Laka*, Binmo, TopVoice*, WeRoom*, HalaMe*, Catchii*, Soyo*, Yoso*, Jado*, Yapie*, Yohib*, Habi*, Meego*, HiJoy*, HelloYo*, Yari*',
  'Songora, SoMatch, Chingari, Vocoo, Cheero, Faby Star, TalkHouse, TalkTalk*, Talkin*, Talkinch, CastChat, StarXen, RaidCall, Turkcord, Popup*, Clubhouse, Wakie, Spooncast, Hakuna*, StarMaker, Weelife',
  // Live streams
  'Bigo, Likee, Mico, Poppo, Migo*, Tango*, Chamet, Uplive, LiveMe, LiveU*, Kwai, Jaco*, NimoTV, Trovo, NonoLive, DLive*, VigoLive, VigoVideo, SuperLive, Plamfy, StreamKar, BuzzCast, GogoLive, VivoLive, FogoLive',
  'LopMe, HaLive*, Niki Live, Crush Live, Nova Live, Mango Live, Aloha Live, Asha Live, Firefly Live, Uhu Live, C2 Live, Bobbo Live, PepLive, EleLive, BoloUp, Hypizo, Orva, Ayvo, Fingirdek*, Goygoy*, Sango*, Kimy*',
  'Tikko*, Tiko*, YouNow*, Soop*, Sociable*, Erra*, Higo*, Vone*',
  // Video chat and matching
  'Azar*, Omegle, OmeTV, Omega*, WeLive, Camsea, CamSurf, Chatspin, Chatroulette, ChatHub, CooMeet, Camfrog, Paltalk, LivU, LivaUp, Tumile*, MatchPub, MatchU*, Mako*, Bermuda*, Bling*, Tigo*, Chato*, Kiko*, Kito*, Linko*',
  'MiniChat*, JoyChat, ChattyGo, Aveola, Guroja, Olamet, Levoo, Poqe, Mira*, Mirami, Vava*, Vubs, Tolky, Funuo, Nopsy, HiYak*, Hulo*, Flamya, Magmug, Migu*, Omi*, Omo*, YFuns, LiveGo, Soyou*, Papaya*, Winko*, Ohla*, Hiyo*',
  'Vividi*, Chamoji*, Zeetok*, Monkey*, Holla*, YallaChat, Fubby, Yanvo, Kiss Live, JusTalk*, Randoo*, ChatUp*',
  // Dating and chat
  'Tinder, Bumble, Badoo, Tantan, Litmatch, BlindID, Connected2me, Siberalem, Matemet, Tenderu, Pembe Panjur, 99Türkiye, eÇift*, Gönülden Sevenler, Nasipse*, Yonja, Elele*, Hovarda*, Lokum*, Fıstık*, Freka, Anonya, Taksim Chat',
  'Duladul, Meeterview, Ribony, Vebuu, Wamba, Mamba*, Lovoo, Happn, OkCupid, Jaumo, Skout, Waplog, Topface, Mingle2, LovePlanet, Lavinsta, Zoosk, Taimi, Grindr, Hornet*, Blued*, Scruff, Hily*, Muzz*, Muslima*, Bumpy*, Flava*',
  'Hoop*, Yubo*, MeetMe*, SayHi*, Moco*, Spavra, Kipyo, Qulo, Knuddels, HelloTalk, Tandem*, PolyChat, Zepeto, SüperChat*, Goodnight*',
].join(', ');

const squash = (name) => normalizeText(name).replace(/[^a-z0-9]+/g, '');

/** The setting's list, by the squashed name each is matched as: { map: Map(key → the name as written), weak: [key] }. */
export function rivalListOf(list) {
  const map = new Map();
  const weak = new Set();
  for (const raw of String(list ?? '').split(',')) {
    const star = raw.trim().endsWith('*');
    const name = raw.trim().replace(/\*+$/, '').trim();
    const key = squash(name);
    if (key.length < 3 || !/[a-z]/.test(key) || map.has(key)) continue;
    map.set(key, name);
    if (star) weak.add(key);
  }
  return { map, weak };
}

// The filter's rules with only the list's names in them, compiled once per list. A starred name keeps the filter's own
// idea of when it is meant: a place ending ("tango'da yayın"), or right before "uygulaması" for people's names.
let last = { list: null, names: null, rules: null };
function rulesOf(list) {
  if (last.list === list) return last;
  const { map, weak } = rivalListOf(list);
  const keys = [...map.keys()];
  const placed = (k) => DEFAULT_RULES.ambiguous[k] === 'place';
  const nameOnly = (k) => DEFAULT_RULES.rivalNames.includes(k);
  const rules = {
    ...DEFAULT_RULES,
    words: { social: keys.filter((k) => !weak.has(k) || placed(k)) },
    ambiguous: Object.fromEntries(keys.filter((k) => weak.has(k) && placed(k)).map((k) => [k, 'place'])),
    rivalApps: keys.filter((k) => weak.has(k) && !placed(k) && !nameOnly(k)),
    rivalNames: keys.filter((k) => weak.has(k) && nameOnly(k)),
    fuzzy: [],
  };
  last = { list, names: map, rules };
  return last;
}

/**
 * The rival apps a text names, as the list writes them ('Sugo'), in the list's order. `appTalk`: the talk just before
 * was about another app (contact-filter.mjs checkRival), so a starred name alone counts too.
 */
export function rivalsIn(text, list, { appTalk = false } = {}) {
  const { names, rules } = rulesOf(list);
  if (!names.size) return [];
  const found = namesIn(String(text ?? ''), rules, appTalk);
  return [...names].filter(([k]) => found.has(k)).map(([, name]) => name);
}
