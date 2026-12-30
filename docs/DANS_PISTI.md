# Dans Pisti

Odada hazır müzik çalarken jöle karakterler sohbetin üstündeki pistte dans eder. Müzik çalarken odaya gelen hediyeler
pistin seviyesini yükseltir: yeni karakter gelir, ışıklar güçlenir, manzara değişir. Yalnız gösteridir: kimse bir şey
kazanmaz, para ya da elmas dağıtılmaz, şansa bağlı hiçbir şey yoktur.

Planı sahipler Aralık 2026'da onayladı. Durum: **kapalı gelir** (Canlı ayarlar › Dans Pisti › "Dans Pisti açık" 0).

## Nasıl çalışır

1. Oda sahibi, yönetici ya da DJ, odada **Dans Pisti**'ne dokunur (Hızlı kontroller, oda menüsü ya da Müzik penceresi)
   ve hazır müziklerden birini seçer. Pist o an açılır, şarkı baştan sona durmadan döner.
2. Odaya hediye geldikçe üstteki çubuk dolar. Hedefe ulaşınca seviye atlar, sohbete bir satır düşer:
   "🕺 Mert ananası getirdi! Pist 3. seviyede".
3. 10 dakika hediye gelmezse pist bir seviye iner. Son iki dakikada çubukta geri sayım görünür.
4. Müzik durursa, başka bir şarkı açılırsa, YouTube ya da canlı DJ başlarsa pist kapanır.

Hediyenin toplam jetonu sayılır (sunucunun çektiği jeton). Çantadan atılan hediye de değeriyle sayılır (sahipler, 30 Aralık 2026).
Müzik duraklatılmışken gelen hediye de sayılmaz. Oda boşalınca pist baştan başlar.

| Seviye | Gelen | Manzara | Toplam jeton (varsayılan) |
| --- | --- | --- | --- |
| 1 | Muz | Disko | 0 (müzik açılınca) |
| 2 | Çilek | Neon | 2.000 |
| 3 | Ananas | Şeker diyarı | 10.000 |
| 4 | Küp | Su altı | 40.000 |
| 5 | Ahtapot ve kedi | Uzay | 100.000 |

Jetonlar ve düşme süresi panelde, Canlı ayarlar › **Dans Pisti**'nden değişir. Oradaki açma-kapama anahtarı pisti bütün
odalarda birkaç saniye içinde kapatır; çalan müzik çalmaya devam eder.

## Neler hazır, neler eksik

- **Hazır:** sunucu, uygulama, altı şarkı, beş seviyenin dansı, arka resmi, ışıkları ve renkleri.
- **Ayrı yapılıyor:** finans panelinde hazır müzik sayfası (panel ayrı depoda). Uçları burada hazır, aşağıda. O sayfa
  olmadan da pist hazır altı şarkıyla çalışır.
- Bir seviyenin dosyası eksik olursa bir alttaki seviyenin dansı ve resmi görünür, sohbet satırı gelmeyen karakterin
  adını söylemez ("Mert pisti 2. seviyeye çıkardı!").
- **İndirme:** telefon bir seviyenin dansını (1,4–3,2 MB) o seviye ilk görüldüğünde bir kez indirir ve saklar; inene kadar
  alttaki seviyenin karakterleri dans etmeye devam eder. Kalabalık odada seviye atlayınca herkes aynı anda indirir:
  200 kişide en çok yaklaşık 640 MB, bir kereliğine.
- **Denenmedi:** gerçek telefonda (ritme oturma, ısınma, eski telefon). iPhone'da hiç denenmedi.
- Ayı karakteri kullanılmıyor (Meshy AI'nin ücretli planı onaylanmadı).

## Eski APK'lar

Şarkıyı öbür şarkılar gibi duyarlar, pisti görmezler, oda aynı kalır. Pist kapalıyken odanın bilgisinde yeni alan hiç
yazılmaz. Dans videoları katalogda eski APK'nın süzgecinin tanımadığı bir adreste (`/api/fx/d/…`) durur, indirmezler.

## Müzik ve telif

Altı şarkı bizimdir: `app/scripts/pist-muzik.py` hepsini sıfırdan üretir (hazır ses, örnek ya da var olan şarkı yok),
dosyalar `server/api/fx/pist/*.mp3`. Panelden eklenecek şarkıların **herkese açık yayın hakkı şirkette olmalı**; TikTok
videolarındaki ünlü şarkılar kullanılamaz (`YAYIN_HAZIRLIGI.md` madde 16). Şarkının hızı 90–180 BPM arasında olmalı ve
doğru yazılmalı: dans ona göre hızlanıp yavaşlar, her adım vuruşa denk gelir.

## Sunucu

- `dance.mjs`, sayılar `dance-rules.mjs`, göç `200_dance.sql` (`music_tracks` sahipsiz satırlar, `room_dance`).
- Seviyeyi yalnız sunucu hesaplar: hediyenin kendi işlemi içinde, o odanın satırı kilitliyken (`fuelDance`). Uygulama
  seviye ya da jeton göndermez. Pistte hata olursa hediye yine gider.
- Yük: hediye odanın bilgisini yazmaz, yeni durum hediyenin paketinde gider; oda bilgisi yalnız seviye değişince yazılır.
  Düşme için oda başına bir zamanlayıcı vardır. Oda listesi ve `/api/room` sorgusu değişmedi.
- `room_dance` kişi bilgisi tutmaz (oda, jeton, zaman); oda silinince gider, kullanıcının veri kopyasına girmez.

| Çağrı | Ne yapar |
| --- | --- |
| `GET /api/dance` | Hazır müzikler, hedefler ve düşme süresi (müzik seçen kişi için) |
| `POST /api/rooms/music` `{action: 'dance', track}` | Sahip, yönetici, DJ: pisti bu parçayla açar |
| `GET /api/fx/d/<ad>` | Dans, arka resim ya da sunucuyla gelen şarkı (herkese açık, `Range` desteklenir) |
| `GET /api/admin/dance` | Yönetici ve panel: parçalar, açık pist sayısı, sınırlar |
| `POST /api/admin/dance/track` | Yönetici ve panel: parça ekler ya da değiştirir (dosya: yükleme türü `dancemusic`); kayda geçer |
| `POST /api/admin/dance/track/remove` | Yönetici ve panel: parçayı kaldırır; çaldığı odalarda durur |

## Uygulama

- `app/src/components/room/dance-floor.tsx` (pist), `dance-lights.native.tsx` (ışıklar, ekran kartında), `dance-sheet.tsx`
  (müzik seçimi), `app/src/lib/dance-core.ts` (hesaplar), `app/src/lib/live/dance.ts`.
- Seviye başına **tek** video oynar (karakter başına bir tane değil). Video müzikle aynı hızda döner, hizası şarkıya göre
  denetlenir. Kasan telefonda ışıklar önce azalır, sonra kapanır. Işıklar odayla birlikte yeniden kurulmaz (her hediye
  ve girişte), yalnız kendi seviyesi, boyu ya da patlaması değişince (5 Aralık 2026'dan beri).
- Sohbete her zaman yer kalır; pist yalnız artan yeri alır. Herkes kendi telefonunda küçültebilir (ok düğmesi).
- Büyük hediye videosu, giriş efekti ya da emoji penceresi açıkken pist bekler; yazı yazarken yer açar. "Hareketi azalt"
  açıksa dans durur; düşük veri modunda arka resim inmez; efektler kapalıysa pist görünmez.
- Seviye atlayınca ışık halkası, konfeti ve "3. SEVİYE!" yazısı bir kez oynar. Pist bir videodan sonra ya da
  küçültülüp büyütülünce bunları tekrarlamaz (5 Aralık 2026'ya kadar her hediye ve giriş videosundan sonra yeniden
  oynuyordu). Pist beklerken atlanan seviye, bekleme bitince bir kez oynar.

## Yeni dans ya da arka resim eklemek

Dosyaları `server/api/fx/pist/` içine koyup göndermek yeter, uygulama güncellemesi gerekmez:

- `seviye-N.mp4`: 16 vuruş, 120 BPM, **tam 8 saniye**, 24 kare/sn, 960×832 (üst yarı renk, alt yarı saydamlık), H.264
  main, sessiz, yarım saniyede bir anahtar kare. Son kareden ilk kareye geçiş görünmemeli.
- `sahne-N.webp` (ya da `.jpg`): 720×1280, koyu ve sakin; üstünde isimler ve sohbet okunur.

Dans, jöle karakterlerin projesinde (TikTok videolarının projesi) yeni dört dosyayla çizilir; oradaki eski dosyalar
değişmedi (`floor_worlds.py` manzaraların ek parçalarıdır):

```
blender -b -P blender/floor_scene.py -- banana <klasör>     # 192 kare; kadro virgülle: strawberry,banana
python tools/make_floor.py <klasör> seviye-1.mp4            # gölgeler ve paketleme
blender -b -P blender/floor_stage.py -- disco sahne.png     # arka resim: disco, neon, candy, underwater, space
```

Testler: `server/api/test/dance.test.mjs`, `app/tests/dance.test.ts`, `app/tests/live-room-bus.test.ts`,
`app/tests/fx-videos.test.ts`.
