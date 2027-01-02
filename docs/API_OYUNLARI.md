# API oyunları: başka şirketlerin oyunları, uygulamanın kendi jetonuyla

Oyunlar ek bir etkinliktir ama ayrı bir yer gibi görünmez: aynı jeton, aynı cüzdan. Sağlayıcının (ilk olarak TingU)
oyunu kendi sunucusunda oynanır; bizim sunucumuz yalnız cüzdandır. Sağlayıcının yapısına biz uyarız.

## Sahiplerin kuralları (12 Aralık 2026)

- **Aynı jeton:** oyunda harcanan önce varsa eski oyun jetonundan, sonra jetondan düşer. **Kazanç normal jeton** olur
  (kanal `oyun`): hediyede ve her yerde kullanılır.
- **Cömertlik:** oyunda harcanan satın alınmış jeton Cömertlik'e sayılır (hediye gibi). Geri verilen harcama düşülür.
- **Kim oynar:** herkes **Cömertlik Lv.10**'dan (ayar `games_min_wealth`) **ya da Yankı Lv.6**'dan (ayar `games_min_charm`, 15 Ara 2026; ikisinden biri yeter); **onaylı bir ajansın sahibi** seviyesiz.
  Yayıncılar da Lv.10 ister. Doğum tarihi sorulmaz.
- **Nerede:** odada sol alttaki **⋯ menü › Oyunlar**: odanın alt yarısında açılır, oda üstte sürer. **Profil › Oyun
  merkezi**: tam ekran. Ana sayfada kısayol yok.
- **Sunucudan açılır, Şanslı hediye gibi:** Canlı ayarlar › Odalar ve oyunlar › **Oyunlar** (`games_on`) kapalıyken
  uygulamada oyunlardan hiçbir şey görünmez, liste boş gelir, yeni harcama alınmaz (süren turun kazancı ve iadesi yine
  işler).
- **Oyun kuruşu (TingU, 12 Aralık 2026):** TingU'nun bakiyesi virgülden sonra 2 hanelidir (kazanç 0,01'e kadar
  iner, yuvarlanmaz). Jeton her yerde tam sayı kalır; 1 jetonun altındaki kısım kişinin **oyun kuruşunda** bekler
  (0–99, yüzde bir jeton). Oyun bakiyeyi jeton + kuruş olarak görür; uygulama yalnız tam jetonu gösterir. Kazancın tam
  kısmı normal jeton olur, kalanı kuruşa eklenir, 100 olunca 1 jeton olur. Harcama önce kuruştan, sonra jetondan düşer
  (bozulan jetonun artanı kuruşa geçer). İade de kuruşuyla döner. Kuruş Finans › Cüzdan'da kişinin Jeton kutusunda
  görünür; para denetimi (`gamecents`) onu da sayar.
- **Jeton yükle:** oyunun içindeki yükleme düğmesi uygulamanın Jeton yükle ekranını açar; dönünce oyun haber alır.
- Uygulamada "bahis" kelimesi geçmez.

## Panelden yönetim

Finans paneli › **API oyunları** (yetki `app.games`):

1. **Sağlayıcı ekle:** tür **TingU**, kimlik `tingu`, ad, açılış adresi (alanlarıyla, örnek:
   `https://h5-demo.tingu.net/?user_id={player}&token={token}&merchant=similar&game_id={game}&language={lang}&show_share=false`),
   TingU'nun verdiği **gizli anahtar** (bir kez girilir, hiç gösterilmez, panelin ve uygulamanın denetim kaydına
   yazılmaz) ve TingU'nun **IP adresleri** (başka adresten gelen çağrı reddedilir).
2. **TingU oyunlarını ekle:** TingU'nun bize verdiği listedeki 65 oyunun hepsi **Kapalı** olarak gelir (her biri kendi
   adresi, ikonu ve kategorisiyle). TingU yeni oyun verince **Listeyi yapıştır** (Excel tablosu kopyala-yapıştır):
   yalnız yeniler eklenir.
3. Her oyunun yanında **Açık/Kapalı düğmesi**: tek tıkla açılır, kapanır. "Yöneticiler ve test hesapları" Düzenle'den seçilir (yöneticiler ve Canlı ayarlar › Test hesapları'ndaki ID'ler görür).
4. Sağlayıcıyı da açın, sonra Canlı ayarlar'dan **Oyunlar**'ı açın.
5. TingU'ya üç adresi verin: `https://<alan adı>/api/games/wallet/tingu/userinfo`, `…/balance`, `…/reimburse`.

Standart tür (bizim kendi cüzdan belgemiz, aşağıda) da durur: o türde anahtarı uygulama üretir ve bir kez gösterir.

**Canlı ayarlar › Odalar ve oyunlar › Oyunlar:**

| Ayar | Varsayılan | Ne yapar |
|---|---|---|
| `games_on` Oyunlar | Kapalı | Açıkken oyunlar uygulamada görünür. Açmak iki kez sorulur. |
| `games_min_wealth` En az Cömertlik | 10 | Oynamak için gereken seviye (onaylı ajans sahibi seviyesiz). |
| `games_min_charm` ya da en az Yankı | 6 | Cömertliği yetmeyen bu Yankı seviyesiyle de oynar; 0: Yankı ile açılmaz. |
| `provider_min_bet` Tek seferde en az | 10 jeton | Bir harcamada en az bu kadar (0: en az yok). |
| `provider_max_bet` Tek seferde en çok | 5.000 jeton | Bir harcamada en çok bu kadar. Bahis basamaklarını (en çok 6) TingU kendisi seçer; bu aralıktaki her tutar (iki hane) alınır, liste kodda yok. |
| `provider_max_win_x` Bir turda en çok | 500 kat | Bir turun kazancı o turdaki harcamanın en çok bu kadar katı. |
| `games_provider_fee_pct` Sağlayıcı (TingU) komisyonu | %12 | Oyun sağlayıcının net oyun gelirinden (bahis − kazanç) aldığı pay; eksiye düşerse 0. Yalnız panelin Oyun kazancı karesi kullanır (Kalan, TingU komisyonu, Bize kalan); para hareket ettirmez. |

**Rapor:** bugün, hafta, ay, 180 gün; oyun başına tur, oyuncu, harcanan, kazanç, bizde kalan, geri verilen.

**Ana panel › Oyunlar karesi** (14 Ara 2026): seçilen dönemin (bugün, dün, 7 gün, 30 gün, bu ay) bahis, ödenen kazanç ve platform kazancı (bahis − kazanç); tıklayınca günlük döküm, oyunlar (RTP %; açık her oyun, dönemde oynanmasa da 0 ile), en çok oynayanlar (uygulama ID'siyle), son işlemler, iade ve reddedilen geç bahis. Test hesapları (Canlı ayarlar › test_ids) ayrı tutulur, istenirse onlar ya da herkes seçilir (`GET /api/admin/games/summary`).

**Saklama ve hesap silme:** açılışlar 30 gün, cüzdan işlemleri 180 gün saklanır. Verilerimin kopyası açılışları,
işlemleri ve sağlayıcıya verilen oyuncu numarasını taşır. Hesap silinince bunlar silinir; jeton defteri kalır.

## Uygulamada

- Kod: `app/src/lib/api-games-core.ts` (cevapları güvenli okur, TingU köprüsü), `app/src/lib/live/api-games.ts`
  (`useGamesOn`: `/api/config` içindeki `games`), `app/src/app/oyunlar.tsx` (Oyun merkezi), `app/src/app/oyun.tsx`
  (tam ekran oyun), `app/src/components/room/room-games.tsx` (odada yarım ekran), `app/src/components/api-game-view.tsx`
  (WebView). Testler: `app/tests/api-games.test.ts`.
- **Gecenin oyunu** (22 Ara 2026): sunucu her gece 00.00'da (Türkiye) seçer, `GET /api/games` › `night`. Biten günde en
  çok gerçek kişinin bahis yaptığı, herkese açık oyun; kişi sayılır, jeton ya da tur değil. İade edilen bahis ve test
  hesapları sayılmaz. Eşitlikte ya da kimse oynamadıysa oyunlar günle sırayla döner. Gün içinde yalnız oyun kapanırsa ya
  da açık oyunlar değişirse değişir. Vitrinde başta durur ve şeridi taşır; seçili rafta değilse o rafın ilk oyunu
  şeritsiz çıkar. Eski uygulamalar ilk rafın ilk oyununu gösterir. Test: `server/api/test/night-game.test.mjs`.
- **Telefonda tek oyun açık kalır** (2 Ocak 2027, `app/src/lib/open-game.ts`): oyun açıkken odaya dönülüp oradan yeniden
  açılınca arkada kalan oyun kapanır; yoksa TingU arkadakine "Hesabına başka bir konumdan giriş yapıldı" der ve eski
  bakiyeyle durur. Sunucu yeni oyunu açmazsa eskisine dokunulmaz. Test: `app/tests/open-game.test.ts`.
- Oyun yalnız sunucunun verdiği `https` adresini açar; başka uygulama açamaz, dosyalara erişemez.
- **TingU köprüsü:** sayfaya oyunun kendi betiklerinden önce `sgame_inside` (Android), `webkit.messageHandlers` (iOS) ve
  `sgame_flutter` konur; hepsi uygulamaya tek mesaj olur. Oyun → uygulama: `showRecharge` (Jeton yükle açılır),
  `closeGame`, `closeChangeGameAni`, `updateAppCoin` (bakiye sunucudan okunur), `eventVibrat` (10–1000 ms);
  `shareScreenShot` yok sayılır. Uygulama → oyun: `recharge_end()`, `application_enter_background()`,
  `application_enter_foreground()`.
- Yeni APK gerekir (uygulamada OTA yok). Eski APK'lar oyunları görmez.
- **Kazanç duyurusu** (14 Aralık 2026): tek seferde en az 10.000 jeton (panel: Hediye ve mağaza › Kazanç duyurusu ›
  Oyun kazancı) ödenen kazanç bütün odalarda küçük bir bantla duyurulur: kazananın adı, oyunun adı ve **kendi ikonu**,
  kazanç ve turun bahsi biliniyorsa kat. Tekrar gelen aynı çağrı duyurulmaz; test hesaplarınınki hiç duyurulmaz.
  15 Aralık 2026'dan beri bandı yalnız Cömertlik ya da Yankı 6 ve üstü görür (kazanan, onaylı ajans sahipleri ve
  yöneticiler seviyesiz).
  Ayrıntı: [`HEDIYE_YONETIMI.md`](HEDIYE_YONETIMI.md) › Kazanç duyurusu.

## Kendi oyunlarımız: Yörünge ve Rüzgâr

22 Aralık 2026'dan beri Yörünge aynı kapıdan, `standard` türünde bir sağlayıcı (`yorunge`) olarak bağlıdır. Sayfası
sitemizde, turları bizim sunucumuzdadır; jetonu yalnız aşağıdaki cüzdan çağrılarıyla hareket eder. Sağlayıcı komisyonu
düşülmez. Kurallar, açma sırası ve ayarları: [`YORUNGE.md`](YORUNGE.md).

24 Aralık 2026'dan beri **Rüzgâr** (panelde Rüzgâr Gülü, sağlayıcı `ruzgar`) da öyledir, ama oyun listesinde çıkmaz: yalnız
odada, roketin üstünde simgesi durur. `GET /api/games` onu `games`'te değil `inRoom: { id, name, icon, orientation }`
alanında, yalnız görecek kişiye verir (Cömertlik ya da Yankı 6). Simgenin resmi ve adı buradan gelir, uygulamada yoktur.
Ayrıntı: [`RUZGAR.md`](RUZGAR.md).

## Henüz açık olanlar (TingU'ya sorulacak)

- Bilinmeyen bir `orderId` ile gelen `reimburse`: o turda harcama varsa kaçan kazanç sayılıp ödenir, yoksa zamanı
  geçmiş harcama sayılıp işaretlenir (geç gelirse reddedilir). TingU'nun anlamı doğrulanmalı.
- Canlı oyun adresleri (şimdiki liste `h5-demo` deneme adresi), canlı IP'ler. (Deneme sunucusunun IP'si TingU'nun tablosunda: 52.76.101.48.)
- Telefonda deneme: oyunun açılması, sesi, odanın sesiyle birlikte, Jeton yükle dönüşü.

---

## Sağlayıcı için teknik bilgi (Technical notes for game providers)

Tutarlar her zaman **tam sayı jeton** (`currency: "COIN"`). Bir oyuncunun bakiyesi bizim sunucumuzdadır; siz yalnız
bizim cevabımıza göre davranırsınız.

### 1. Oyunun açılması (launch)

Oyuncu oyuna dokununca uygulama bizden bir adres alır ve onu açar. Adres, sizin verdiğiniz şablondan doldurulur:

```
https://games.example.com/play?token={token}&game={game}&lang={lang}&player={player}&lobby={lobby}
```

| Alan | Ne |
|---|---|
| `{token}` | Oturum belirteci (zorunlu, 43 karakter, `A-Z a-z 0-9 _ -`). Her cüzdan çağrısında geri gönderin. 6 saat bahis alır. |
| `{game}` | Oyunun sizdeki kodu. |
| `{lang}` | `tr`. |
| `{player}` | Oyuncunun size özel kimliği (32 onaltılık karakter). Her açılışta aynı; başka sağlayıcıda farklı. |
| `{lobby}` | Oyuncunun geri döneceği adres (`similarclub://oyunlar`). |

Değerler URL'e uygun kodlanır. Adres `https://` olmalı; başka alan yazılamaz.

### 2. Cüzdan çağrıları

```
POST https://<alan adı>/api/games/wallet/<sağlayıcı kimliği>
Content-Type: application/json
X-Timestamp: 1764331200                      (unix saniye)
X-Signature: <hex HMAC-SHA256(gizli anahtar, "<X-Timestamp>.<ham gövde>")>
```

- İmza, gönderdiğiniz **ham gövde baytları** üzerindedir (JSON'u yeniden yazmayın). Büyük-küçük harf fark etmez.
- Zaman bizim saatimizden en çok **300 saniye** farklı olabilir.
- Gövde en çok 10 KB. Cevap her zaman JSON: `{ ok, balance, currency: "COIN", txId?, error? }`.

Örnek imza (Node.js):

```js
const raw = JSON.stringify(body);
const ts = String(Math.floor(Date.now() / 1000));
const sig = crypto.createHmac('sha256', SECRET).update(`${ts}.${raw}`).digest('hex');
```

### 3. Eylemler

| `action` | Gövde | Başarılı cevap |
|---|---|---|
| `authenticate` | `{ action, token }` | `{ ok: true, player, name, balance, currency, game }` (ad maskeli: `Ayş**`; `game` sizin oyun kodunuz) |
| `balance` | `{ action, token }` | `{ ok: true, balance, currency }`: bir bahsin şu an alabileceği (oyun jetonu + jeton) |
| `debit` (bahis) | `{ action, token, txId, roundId, amount }` (1 ≤ amount ≤ en yüksek bahis) | `{ ok: true, balance, currency, txId }` |
| `credit` (kazanç) | `{ action, token, txId, roundId, amount }` (amount ≥ 0; kayıp turu `0` ile kapatın) | `{ ok: true, balance, currency, txId }` |
| `rollback` (bahis iadesi) | `{ action, token, txId, refTxId, roundId? }` | `{ ok: true, balance, currency, txId }` |

Kurallar:

- **`txId` tekildir** (sağlayıcı başına; `A-Z a-z 0-9 . _ : -`, en çok 100). Aynı çağrıyı aynı alanlarla tekrar
  gönderirseniz ilk cevabı alırsınız, hiçbir şey ikinci kez işlemez. Aynı `txId` başka alanlarla gelirse
  `409 tx_conflict`. Zaman aşımında aynı çağrıyı tekrar göndermek güvenlidir.
- **`roundId`** bir oyuncunun turudur. `credit` yalnız bu oyuncunun, iade edilmemiş bahsi olan bir turuna yazılır. Bir
  turun kazançlarının toplamı o turun bahislerinin en çok 500 katı (ayar) olabilir.
  **TingU:** bahsi olmayan bir turla gelen kazanç (oyunun bonusu, ör. Fishing Tycoon'un kurtarma kedisi; her TingU
  oyunu için; Kumbara gibi dünün atışlarını bugün yeni açılışta ödeyenler de) oyuncu bu sağlayıcıda hiç bahis
  yapmışsa ödenir; gün, açılış ya da oyun sınırı yok. Sınır: oradaki bütün kazançları bütün bahislerinin en çok
  500 katı. Hiç bahsi yoksa `round_not_found` (15 ve 17 Ara 2026).
- **`rollback`**, `refTxId` bahsini tam geldiği yere (oyun jetonu, jeton) iade eder; yalnız o turda henüz hiç `credit`
  yoksa. Aynı bahis ikinci kez iade edilirse `ok` döner, bir şey kımıldamaz. Bilinmeyen bir `refTxId` için de `ok` döner
  ve o `txId` işaretlenir: o bahis sonradan gelirse `409 tx_rolled_back` ile reddedilir, jeton düşmez.
- Oyun ya da sağlayıcı kapandıysa veya belirtecin süresi dolduysa **yeni bahis** alınmaz; ama süren turların `credit` ve
  `rollback` çağrıları kabul edilir.
- Jetonsuz (ücretsiz) sağlayıcı yalnız `authenticate` çağırabilir; bakiyesi `0` döner.

### 4. Hata kodları

| HTTP | `error` | Ne zaman |
|---|---|---|
| 400 | `bad_request` | Gövde JSON değil ya da alanlar eksik/yanlış |
| 401 | `bad_signature` | İmza tutmuyor (yanlış anahtar, değişmiş gövde) |
| 401 | `bad_timestamp` | `X-Timestamp` yok ya da 300 sn'den eski/ileride |
| 402 | `insufficient_funds` | Bakiye yetmiyor (`balance` alanında bakiye) |
| 403 | `token_invalid` | Belirteç bizde yok ya da başka sağlayıcının |
| 403 | `token_expired` | Belirtecin 6 saati doldu (yeni bahis yok; kazanç ve iade işler) |
| 403 | `player_blocked` | Hesap silinmiş ya da kapatılmış |
| 403 | `wallet_off` | Ücretsiz sağlayıcı jeton işlemi istedi |
| 404 | `unknown_provider` | Adresteki sağlayıcı kimliği yok |
| 409 | `game_closed` | Oyun ya da sağlayıcı kapalı |
| 409 | `bet_limit` | Bahis en yüksek bahisten büyük |
| 409 | `limit_reached` | Oyuncunun kendi günlük harcama sınırı doldu |
| 409 | `win_limit` | Turun kazancı bahsin izin verilen katını geçiyor |
| 409 | `round_not_found` | Kazancın turunda bu oyuncunun geçerli bahsi yok |
| 409 | `round_settled` | İade istenen bahsin turunda kazanç yazılmış |
| 409 | `tx_conflict` | Aynı `txId` başka alanlarla ya da başka oyuncu için |
| 409 | `tx_rolled_back` | Bu `txId` önceden iade edildi (işaretli); bahis alınmadı |
| 413 | `too_large` | Gövde 10 KB'tan büyük |
| 500 | `internal_error` | Bizde hata; aynı çağrıyı tekrar gönderin |

### 5. Örnek akış

```
→ { "action": "debit", "token": "…", "txId": "b-1001", "roundId": "r-77", "amount": 250 }
← { "ok": true, "balance": 4750, "currency": "COIN", "txId": "b-1001" }
→ { "action": "credit", "token": "…", "txId": "w-1001", "roundId": "r-77", "amount": 600 }
← { "ok": true, "balance": 5350, "currency": "COIN", "txId": "w-1001" }
```

Kayıp tur: `credit` `amount: 0`. Oyun hatası: `rollback` `refTxId: "b-1001"`.

---

**Kod:** `server/api/game-providers.mjs` (uçlar), `server/api/game-provider-rules.mjs` (imza, adres, gövde kuralları),
`server/api/migrations/140_game_providers.sql` (`game_providers`, `provider_games`, `game_sessions`, `game_wallet_tx`).
Para denetimi `money-check.mjs` › `games`: her işlemin jeton defterindeki satırları (`gp:<sağlayıcı>:<txId>`) satırın
yazdığıyla aynı mı. **Testler:** `server/api/test/game-providers.test.mjs`, para karıştırma testinde bahis, kazanç ve
iade (`test/money-fuzz.test.mjs`).

### 6. TingU (kind `tingu`)

TingU calls our wallet its own way (its Backend Integration Guide); the money rules are the same as above.

- Addresses: `POST /api/games/wallet/<provider>/userinfo`, `/balance`, `/reimburse` (no `/barrage`).
- Body `application/x-www-form-urlencoded`; headers `X-Timestamp` (ms, ±300 s) and
  `X-Sign = md5(timestamp + values sorted by key + secret)`. Calls only from the provider's IP list.
- Answer always HTTP 200: `{ code, message, data }`. `200` ok, `400` error (closed, limit, conflict), `401` sign,
  timestamp or IP, `402` token expired or unknown player, `403` insufficient balance, `500`.
- `userinfo {userId, gameId, token}` → `{ id, nickname, avatar, balance }`. `userId` is our 10-digit number for the
  player (one per provider, `game_players`), never our account id.
- `balance {userId, gameId, roomId, roundId, orderId, amount}`: `amount < 0` a spend, `> 0` a win (normal coins, under
  the round cap), two decimals at most (`"600.00"`, `"0.37"`; a third non-zero decimal is refused, never rounded).
  Round = `roomId:roundId`; `orderId` is the idempotency key. Amounts are kept in hundredths: a spend takes
  `⌈(cents − game_cents) / 100⌉` whole coins the usual way and leaves the change in `users.game_cents` (0–99); a win
  adds to `game_cents` and its whole coins go in as normal coins (`game_wallet_tx.cents` / `cent_leg`, migration 246).
  A spend given back puts its hundredths back: one whole coin less when what it left in `game_cents` was spent since,
  a whole coin as a normal coin (ref `…:k`) when `game_cents` would pass 99. Every balance TingU gets is
  coins + `game_cents` / 100.
  → `{ balance, orderId, incrId }` (`incrId` always grows).
- `reimburse` (same fields, `amount > 0`): a known spend is given back once; a known win is a no-op; an unknown
  `orderId` is paid as a missed win when the round has a spend standing, else marked as a timed-out spend.
- A win (`amount > 0`) on a round with no spend of its own (a game's bonus, any TingU game): paid when the player
  ever spent with this provider (no day, launch or game window: a Kumbara pays yesterday's shots in a new launch),
  all their wins there at most all their spends there × the cap; else `round_not_found`.
- Launch: the game's own address from the panel (or the provider's), with `{player}`, `{token}`, `{game}`, `{lang}`.
- Avatar: `GAMES_AVATAR_URL` (env, one general picture; empty: none). No profile photo goes to the provider.
