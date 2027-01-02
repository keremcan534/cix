# Güzellik ve filtre

Kendi kameranın görüntüsü: cilt, yüz, göz, burun, ağız, renk ayarları ve 36 renk filtresi. Görüntülü aramada ve odadaki
kamera koltuğunda aynı ayarlar çalışır; karşı taraf senin gördüğünün aynısını görür. Android ve iPhone.
Her şey telefonda olur: yüze ait hiçbir bilgi saklanmaz, hiçbir yere gönderilmez.

## Nereden açılır

| Yer | Nasıl |
|---|---|
| Görüntülü arama | Kendi küçük görüntünün altındaki **Güzellik** düğmesi (eskiden dokundukça Hafif / Orta / Güçlü yapan düğme) |
| Oda, kamera koltuğu | Kendi görüntünün köşesindeki ✨; ya da koltuğuna dokun › **Güzellik ve filtre** (Kamerayı aç/kapat'ın altında) |
| Ayarlar | Görünüm ve erişilebilirlik › **Güzellik ve filtre**: önden deneme, görüntüyü yalnız sen görürsün |

Panel (`app/src/components/beauty/studio.tsx`): kameran tam ekran, altta **Güzellik**, **Filtre** ve **Yakınlaştır** sekmeleri. Dört hazır
set (Doğal, Taze, Işıltılı, Sahne), 40 ayar, 36 filtre; her birinin kaydırıcısı var. **Karşılaştır** basılı tutulunca ilk
hâlini gösterir: yalnız sana, karşı tarafın görüntüsü değişmez. **Sıfırla** açık olan sekmeyi temizler.

**Yakınlaştır** (sahipler, 1 Ocak 2027): 1× – 3×, çubukla, − / + ile ya da hazır boylarla. Gönderilen görüntünün ortası kesilip
aynı boyda yollanır (Android `BeautyEffect.zoomed`, iPhone `SBBeauty zoomed:`), bu yüzden hiçbir ayar açık değilken de, iki kamerada
da çalışır ve karşı taraf aynısını görür. Seçim telefonda kalır, aramada ve odada ortaktır. Eski sürümde sekme çıkmaz (`hasZoom`).

## Kurallar

- Seçim yalnız telefonda durur (`similarclub:beauty:v2`): her ayar, filtre, her filtrenin ve her hazır setin gücü. Uygulama
  kapanınca, oda ya da koltuk değişince, kamera kapanıp açılınca ve hesap değişince aynı seçim gelir; kamera kendiliğinden açılmaz.
  Panelin önizleme kamerası da `openCamera` ile açılır; kitaplığın kendi `mediaDevices` nesnesinden açılan kamera efektsiz kalır.
- Eski düğmenin seçimi taşınır: Kapalı → kapalı, Hafif → Doğal,
  Orta → Taze, Güçlü → Işıltılı.
- Hiç seçim yapmamış kadınlarda **Doğal** açık başlar (eskiden de "Hafif" açık başlıyordu); herkes için panel var,
  ötekilerde kapalı başlar.
- Uzaktan kapatma: panel › Canlı ayarlar › Kapalı özellikler › **Güzellik ve filtre** (`features_off` içinde `beauty`). Kapalıyken
  düğmeler görünmez, kamera olduğu gibi gider; seçimler silinmez.
- Sürüm: yeni AAB ve IPA gerekir. Eski sürümlerde eski düğme çalışır.
- **Maske** (Android) bu etkiden sonra çizilir; yüzün maskesiz gitmemesi kuralı aynen geçerli. iPhone'da maske yok.
- Etki çalışamazsa görüntü olduğu gibi gider. Arka arkaya 30 kare çizilemezse uygulama yeniden açılana kadar kapanır.

## Nasıl çalışır

Bir kare: kamera → `cpp/` motoru → (Android'de maske) → LiveKit. Aynı C++ motoru ve aynı çizim yazısı iki telefonda da kullanılır
(`app/modules/similar-beauty`):

| Parça | İş |
|---|---|
| `cpp/sb_nets` | Üç küçük ağ (Google MediaPipe, Apache-2.0): yüz bulma, 478 yüz noktası, kişi / arka plan ayrımı. LiteRT / TensorFlow Lite |
| `cpp/sb_face` | Noktaları iki kareden birine taşır ve titremeyi söndürür; en çok 3 yüz |
| `cpp/sb_warp` | Yüz ve göz biçimi: tek, sürekli bir ağ üzerinde kaydırma; yüzün kenarında yırtılma olmaz |
| `cpp/sb_look` | Renk ayarları ve filtre, 33×33×33 renk tablosu (hazır dosya yok, sayılardan kurulur) |
| `cpp/sb_shaders.h` | Çizim, tek yazı: Android'de GLSL, iPhone'da Metal olur |
| `android/.../BeautyEngine.java`, `cpp/sb_gl` | Android çizimi (OpenGL ES 3) |
| `ios/SBMetal.mm`, `ios/SBBeauty.mm` | iPhone çizimi (Metal) ve WebRTC'ye bağlanışı |

- **Hız denetimi:** motor her karenin süresini ve telefonun ısısını izler; ağırlaşınca adım adım hafifler (yüz noktaları seyrekleşir,
  bulanıklık küçülür, en sonda görüntü bir süre olduğu gibi gider), soğuyunca geri döner. Hiçbir ayar açık değilken kare hiç işlenmez.
- Güç: 100'de fark açıkça görünür (27 Aralık'ta sahibin isteğiyle artırıldı); şekil katsayıları `sb_warp.cpp`, cilt ve göz `sb_shaders.h` içinde. Katsayı değişirse
  hazır setlerin sayıları da (`beauty-core.ts` `SETS`) ona göre ayarlanır ki setler doğal kalsın.
- Ayar eklemek: `sb_params.h` ve `beauty-core.ts` `ENGINE_ORDER` listelerinin **sonuna** (sıra değişirse eski ayarlar karışır; `tests/beauty.test.ts` bakar),
  simge `scripts/beauty-icons.mjs`.
- iPhone'da oda kamerası arka plandayken güzellik ve yakınlaştırma: `docs/KAMERA_ARKA_PLAN_IPHONE.md`.
- Kamera etkilerini takan yer: `app/src/lib/camera-effects.ts`; kamera açıldığı an, ilk kare gitmeden.

## Bilgisayarda deneme

`app/modules/similar-beauty/tools/render.py` motoru masaüstünde aynı çizim yazısıyla çalıştırır (bir portre ver, sonucu gör).
Filtrelerin küçük resimleri de aynı renk tablosuyla, üretilmiş bir portreden çizildi. Gerçek kişilerin fotoğrafı depoya konmaz.
`tools/standard_ops.py`: kişi ayırma ağını, telefondaki kitaplığın bilmediği tek işlemi eşdeğeriyle değiştirerek çevirir (fark 0).
`tools/msl.cpp`: iPhone'un derleyeceği çizim yazısını basar; iOS derlemesi bunu önceden derler.

## Telefonda denenecekler

0. Hatırlama, Android ve iPhone: filtre ve ayar seç, uygulamayı kapat aç. Ayarlar › Güzellik ve filtre'de kendi kameran seçiminle mi
   geliyor? Odada kamerayı aç, kapat aç, koltuktan inip bin, başka odaya geç; görüntülü ara: hiçbirinde yeniden ayarlamadan aynı mı?
1. Görüntülü arama, iki telefon: panelden her sekmede birkaç ayar; karşı taraf aynısını görüyor mu, Karşılaştır'ı görmüyor mu?
2. Başı hızlı çevir, gözlük tak, elini yüzünün önünden geçir, ışığı kıs: yüzün kenarında titreme var mı?
3. Yakınlaştır (1× – 3×): ayarlar kapalıyken ve açıkken, ön ve arka kamerada, iki telefonda; karşı taraf aynısını görüyor mu, görüntü takılıyor mu?
4. Kamerayı çevir, telefonu yan çevir, aramayı arka plana alıp dön.
5. Oda, kamera koltuğu: ✨ düğmesi; ses kesilmiyor mu, 10 dakika sonra telefon ısınıyor mu?
6. Android'de maske açıkken güzellik: maske yerinde mi, yüz bir an bile görünmüyor mu?
7. Zayıf bir Android telefonda "Sahne" seti: görüntü takılıyor mu?
