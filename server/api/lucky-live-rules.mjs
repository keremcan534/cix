// Şanslı hediye's switch (lucky.mjs, docs/LUCKY_HEDIYE.md) as a Canlı ayarlar entry (live-registry.mjs, the room keys'
// shape). Pure, like the registry, so the app's tests can import it. The packages, their odds, the recipient's share
// (Alıcı payı) and the daily payout limit stay in lucky_config, saved from the panel's Şanslı hediye ayarı page
// (POST /api/admin/lucky/config): they are versioned there, and a send is played at the version the phone showed.
export const LUCKY_GROUP = 'Şanslı hediye';
export const LUCKY_AMOUNTS = {
  // Owners, 11 Dec 2026: back with the next APK, behind a panel switch that starts off (the store's "simulated gambling"
  // declaration first). Off: no package in GET /api/lucky, none of their videos in the catalog, /api/config says
  // nothing of them (the app shows nothing), and every send is refused (409 lucky_closed).
  lucky_gifts_on: {
    group: LUCKY_GROUP,
    field: 'luckyGiftsOn',
    label: 'Şanslı hediye',
    default: 0,
    bounds: { min: 0, max: 1, step: 1 },
    unit: '',
    help: '1: odadaki hediye panelinde Şanslı sekmesi görünür ve Şanslı hediyeler gönderilebilir (paketler, olasılıklar ve alıcı payı Hediye ve mağaza › Şanslı hediye ayarı sayfasında). 0: uygulamada Şanslı hediyelerden hiçbir şey görünmez, gönderim reddedilir. Eski uygulamalar (Şanslı sekmesi olmayan) etkilenmez.',
    text: (a, b) => `Şanslı hediye: ${a === '1' ? 'açık' : 'kapalı'} → ${b === '1' ? 'açık' : 'kapalı'}.`,
  },
  // Owners, 11 Dec 2026: "şanslı hediyeler cömertlik 2 de açılsın"; checked on every send, with the 18 years.
  lucky_min_wealth: {
    group: LUCKY_GROUP,
    field: 'luckyMinWealth',
    label: 'Şanslı hediye için Cömertlik seviyesi',
    default: 2,
    bounds: { min: 0, max: 50, step: 1 },
    unit: '',
    help: 'Şanslı hediye göndermek için kişinin Cömertlik seviyesi en az bu kadar olmalı. Altındakiler hediye panelinde Şanslı sekmesini hiç görmez; seviyeye ulaşınca sekme kendiliğinden gelir. 0: seviye şartı yok.',
    text: (a, b) => `Şanslı hediye için Cömertlik Lv.${a} → Lv.${b}.`,
  },
  // Owners, 15 Dec 2026: "yankı seviyesi 2 şanslı hediyeler": Cömertlik or Yankı, either is enough.
  lucky_min_charm: {
    group: LUCKY_GROUP,
    field: 'luckyMinCharm',
    label: 'Şanslı hediye için Yankı seviyesi',
    default: 2,
    bounds: { min: 0, max: 50, step: 1 },
    unit: '',
    help: 'Cömertlik seviyesi yetmeyen biri, Yankı seviyesi en az bu kadarsa da Şanslı hediye gönderebilir (ikisinden biri yeter). 0: Yankı ile açılmaz, yalnız Cömertlik.',
    text: (a, b) => `Şanslı hediye için Yankı Lv.${a} → Lv.${b}.`,
  },
};
