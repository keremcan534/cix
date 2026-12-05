# API oyunları: başka şirketlerin oyunları, bizim cüzdanımızla

Tarih: 28 Kasım 2026 (sahiplerin kararı: kendi yerleşik oyunlarımız APK'dan çıkıyor; oyunlar bölümüne başka şirketlerin
oyunları API ile bağlanabilsin).

## Kısaca

- Bir **oyun sağlayıcısı** (oyunları kendi sunucusunda çalıştıran şirket) uygulamanın Oyunlar bölümüne bağlanır. Oyun
  telefonda sağlayıcının sayfası olarak açılır; jeton bizim cüzdanımızda kalır. Sağlayıcının sunucusu her bahiste ve her
  kazançta bizim sunucumuza sorar ("seamless wallet", sektörün alışılmış yolu).
- **Bugün hiçbir şey açık değil.** Sağlayıcı yok, liste boş. Yönetim bir sağlayıcı ve oyun ekleyip açmadan kimse bir şey
  görmez.
- **Para kuralı güvenli tarafta:** bahis önce oyun jetonundan, sonra jetondan düşer. **Kazanç
  yalnız oyun jetonu** olarak yazılır. Oyun jetonu yalnız oyunda harcanır; hediyeye, elmasa, para çekmeye dönmez. Yani
  bu oyunlardan nakde giden bir yol yok.
- Her oyunun ve her sağlayıcının üç durumu var: **Kapalı**, **Yalnız yöneticiler** (denemek için), **Herkese açık**.
  Bir şans oyununu herkese açmak iki kez onay ister. Herkese açık şans oyunu olan bir sağlayıcıyı herkese açıkken
  sonradan **jetonla oynanır** yapmak da iki kez onay ister: o andan sonra şans oyunları satın alınan jetonla oynanır.

## Hukuk ve mağaza (sizin kararınız, önce bunu okuyun)

- **Satın alınan jetonla oynanan bir şans oyunu, kazanç oyun jetonu olsa da**, [`DENETIM.md`](DENETIM.md) §1'deki açık
  hukuki soruyu **genişletir**. Avukat görüşü alınmadan şans oyunu herkese açılmamalı. Öneri: önce yalnız şans oyunu
  olmayan oyunlar (bulmaca, kelime) ya da jetonsuz sağlayıcılar.
- **Mağaza beyanı:** Google Play ve App Store'da bu oyunlar uygulamanın içeriğidir. İnceleme notlarında ve yaş anketinde
  (IARC) yazılmalı. Bir oyunu incelemeden sonra sunucudan eklemek ya da açmak Apple'da **gizli özellik** (2.3.1), Google
  Play'de aldatıcı davranış sayılır ve geliştirici hesabını kapattırabilir. Oyunun sağlayıcının sitesinden (WebView)
  gelmesi bunu değiştirmez ([`YAYIN_HAZIRLIGI.md`](YAYIN_HAZIRLIGI.md) §3).
- **KVKK:** sağlayıcı kim olduğumuzu bilmez. Ona giden: oturum belirteci, oyunun kodu, dil (`tr`), kişinin o sağlayıcıya
  özel kimliği (bizim kimliğimiz değil; geri çözülemez), adının ilk harfleri (`Ayş**`) ve bakiyesi. Telefon, e-posta, gerçek
  ad, doğum tarihi gitmez. Sağlayıcıyla bir veri işleme sözleşmesi imzalanmalı (siz + avukat).
- **18 yaş:** şans oyunu yalnız doğum tarihi 18 yaş ve üstü olan hesaba açılır; doğum tarihi olmayan hesaba "profilinden
  doğum tarihini ekle" denir. Yaşı küçük görünen hesap listede şans oyununu görmez. Seviye şartı yalnız oyunun kendi en düşük Cömertlik
  seviyesidir (oyun eklenirken seçilir; Yankı seviyesi aranmaz); eski Oyun Salonu seviyesi 30 Kasım 2026'dan beri aranmaz.
  **Ajans onaylı hesap** (onaylı bir ajansın yayıncısı ya da sahibi) Cömertlik seviyesine bakılmadan oynar; 18 yaş şartı
  ona da uygulanır (sahiplerin kararı, 4 Aralık 2026).

## Bir sağlayıcı nasıl eklenir (yönetim)

Panelde (Finans paneli › Para › **API oyunları**, 1 Aralık 2026; yetki `app.games`, hiçbir rolde hazır gelmez: süper
yönetici verir) ya da doğrudan yönetim uçlarıyla:

1. **Sağlayıcıyı ekle:** kimlik (`acme` gibi, küçük harf), ad, **açılış adresi** (sağlayıcının verdiği, `https://` ile
   başlar, içinde `{token}` olmalı), **jetonla oynanır mı** (`money`), durum **Kapalı**.
2. Kayıtta bir **gizli anahtar** üretilir ve **yalnız bir kez** gösterilir. Sağlayıcıya güvenli bir yoldan verin
   (parola yöneticisinin paylaşma özelliği gibi; düz e-postayla ya da mesajla değil). Bir daha görülmez; kaybolursa
   **Anahtarı yenile**.
3. Sağlayıcıya şunu verin: cüzdan adresi `https://<alan adı>/api/games/wallet/<kimlik>` ve bu belgenin "Sağlayıcı için
   teknik bilgi" bölümü.
4. **Oyunları ekle:** bizim kimliğimiz (`yildiz-slot`), sağlayıcının oyun kodu, ad, ikon adresi (https), kategori, şans
   oyunu mu, sıra, ekran yönü (dikey/yatay), en düşük Cömertlik seviyesi. Durum **Yalnız yöneticiler**.
5. Sağlayıcıyı da **Yalnız yöneticiler** yapın; yönetici hesabıyla deneyin: açılış, bahis, kazanç, iade, rapor.
6. Hazır olunca ve hukuk tamamsa: oyunu ve sağlayıcıyı **Herkese açık** yapın. Şans oyununda iki kez onay istenir.
   Jetonsuz başlayan bir sağlayıcıyı sonradan **jetonla oynanır** yapmak da, herkese açık şans oyunu varken, iki kez
   onay ister (5 Aralık 2026'ya kadar sormuyordu).

**Kapatmak:** oyunu ya da sağlayıcıyı **Kapalı** yapın (Acil durumdaki eski **Oyunlar** anahtarı 30 Kasım 2026'da
kaldırıldı; hepsini durdurmak için sağlayıcıları kapatın). Kapalıyken yeni
bahis alınmaz, hiçbir şey düşmez; süren turların kazancı ve iadesi yine işler. **Anahtar sızdıysa:** Anahtarı yenile (eski
anahtar o an çalışmaz; sağlayıcıya yenisini verin). Sızan anahtarla bile bir turun kazancı o turun bahsinin en çok 500
katıdır ve yalnız oyun jetonu yazılır. Jetonla oynanan bir sağlayıcıyı ücretsize çevirmek (`money` kapatmak) için önce
sağlayıcıyı **Kapalı** yapıp kaydedin, açık turların bitmesini bekleyin, sonra jetonsuz yapın: ücretsiz sağlayıcı kazanç
ve iade gönderemez, açık turun bahsi oyuncuda eksik kalırdı. 5 Aralık 2026'dan beri sunucu bunu kendisi denetler:
sağlayıcı önceden kapatılmamışsa ya da son 24 saatte açılıp henüz kapanmamış (kazancı, 0 da olsa, gelmemiş ve iade
edilmemiş) turu varsa jetonsuz yapmayı reddeder ve ne yapılacağını söyler. 24 saatten eski bir açık tur beklenmez (kaybı
0 ile kapatmayan bir sağlayıcı yüzünden sonsuza dek beklenmesin diye).

**Canlı ayarlar › API oyunları:**

| Ayar | Varsayılan | Ne yapar |
|---|---|---|
| `provider_max_bet` En yüksek bahis | 10.000 jeton | Tek bahiste en çok bu kadar; fazlası reddedilir. Yükseltmek iki kez onay ister. |
| `provider_max_win_x` Bir turda en çok kazanç | 500 kat | Bir turun bütün kazançları o turdaki bahislerin en çok bu kadar katı. Yükseltmek iki kez onay ister. |

**Rapor:** Yönetim › API oyunları raporu: bugün, 7 gün, 30 gün ve saklanan 180 gün için oyun başına tur, oyuncu, bahis
(bunun jetonla ödenen kısmı), ödenen kazanç (oyun jetonu), net (bahis − kazanç) ve iade sayısı.

**Eski APK'lar** bu bölümü hiç görmez: yeni uçlar ekleme, eski cevapların hiçbiri değişmedi. Yeni uygulama listeyi
`GET /api/games`'ten okur.

**Saklama ve hesap silme:** açılışlar bitişlerinden 30 gün, cüzdan işlemleri 180 gün saklanır. Verilerimin kopyası
açılışları ve bütün bahis, kazanç ve iadeleri taşır (belirteç hariç). Hesap silinince ikisi de silinir; jeton defteri
(ledger) değişmez. Silinen hesabın süren turuna sağlayıcı kazanç gönderirse reddedilir (`token_invalid`).

## Uygulamada nerede görünür (yeni APK)

> **4 Aralık 2026:** aşağıdaki ekranlar 30 Kasım 2026'daki oyun temizliğinde (`90e107f`) uygulamadan silindi; bugünkü
> APK'da Oyunlar hiçbir yerde görünmez, sağlayıcı eklense de. Aşağısı geri konursa nasıl olacağını anlatır. Geri koymak
> sahiplerin kararıdır (avukat görüşü ve mağaza beyanı) ve yeni APK ister.

- **Oyunlar** üç yerde görünür: profildeki Oyunlar kartı, ana sayfadaki Oyunlar kısayolu ve oda menüsündeki Oyunlar bölümü.
  Üçü de **yalnız sunucu en az bir açık oyun listelediğinde** görünür; bugün hiçbiri görünmez.
- Oyuna dokununca kendi ekranı açılır: üstte oyunun adı ve kapatma düğmesi, altta sağlayıcının sayfası (WebView). Kişi
  odadaysa oda, mikrofonu ve koltuğu arkada devam eder.
- Oyun ekranı yalnız sunucunun verdiği `https` adresini açar. Oyunun içindeki bağlantılar da yalnız `https` olabilir.
  Başka bir uygulamayı (mağaza, telefon) açamaz, telefondaki dosyalara erişemez. Oyun `{lobby}` adresine
  (`similarclub://oyunlar`) giderse oyun ekranı kapanır.
- Oyun kapanınca uygulama bakiyeyi sunucudan yeniden okur.
- Kilitli oyunda (Cömertlik seviyesi yetmiyor) ya da 18 yaş şartında sunucunun cümlesi gösterilir; jeton düşmez.
- Eski APK'lar Oyunlar bölümünü bilmez, API oyunlarını görmez.
- Kod: `app/src/lib/api-games-core.ts` (sunucu cevabını güvenli okur), `app/src/lib/live/api-games.ts`,
  `app/src/app/oyunlar.tsx`, `app/src/app/oyun.tsx`, `app/src/components/api-game-view.tsx`. Testler:
  `app/tests/api-games.test.ts`.

## Henüz yapılmayanlar

- **Telefonda denenmedi:** ilk sağlayıcı bağlanınca bir Android telefonda oyunun açılması, sesi ve odanın sesinin
  birlikte çalışması denenmeli.

- **Finans paneline giden olaylar:** bahsin jetonla ödenen kısmı `coin_spend` olarak gider
  (`item_ref` `api:<oyun>`). İade edilen bahis (rollback) panele gitmez; panelde
  bahis harcaması iadeden biraz fazla görünebilir.
- Alarm (örneğin bir sağlayıcının sürekli hata alması) ve yük testi yok; bir sağlayıcı açılmadan önce yapılmalı.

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
| 403 | `age_restricted` | Şans oyunu ve oyuncu 18 yaşında değil |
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
