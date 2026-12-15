# Aile — Faz 1 (çekirdek)

Sahiplerin "Master Family System v1.0" şartnamesinin ilk uygulama fazı. Plan ve kararlar:
[`AILE_SISTEMI_PLAN.md`](AILE_SISTEMI_PLAN.md) (PR #243). Ekranlar o plandaki tasarımlarla
([`aile-tasarim/`](aile-tasarim/)) aynı dilde yapıldı.

## Ne değişti

**Aile kurmak.** Kurmadan önce koşullar ekranda kişinin kendi durumuyla görünür: Cömertlik seviyesi en az 10 (6 Aralık 2026'dan,
oda açmadaki gibi; Yankı sayılmaz, Canlı ayarlar › Aile), hesap en az 7 günlük, aktif susturma ya da ban yok, başka ailede değil, ayrıldıktan sonraki
bekleme bitmiş. Ücret 5.000 jeton. Kurarken ad, kısa etiket, slogan, kategori, dil, arma (uygulamanın 3B
ikonlarından 12 tane), renk (8 tane) ve kimlerin katılabileceği seçilir. Yönetimin panelden kurduğu aile ücretsizdir ve
koşul aranmaz. Cevabı kaybolan kurma isteği uygulamadan yeniden gelirse kurulan aile döner: ücret bir kez alınır, ikinci
aile kurulmaz; Canlı ayarlar'da ücret 0 iken de böyle (5 Aralık 2026'ya kadar ücretsiz kurmanın tekrarı "Zaten bir
ailedesin" hatası alıyordu).

**Katılmak.** Dört yol var: herkese açık, başvuruyla (başvuruya not yazılabilir), yalnız davetle (davet ve davet kodu),
geçici kapalı. Aile kendi koşullarını koyabilir: en düşük seviye, en az hesap yaşı, dil. Koşullar kendi başına
katılana, başvurana ve davet koduyla gelene uygulanır; yöneticinin gönderdiği davete uygulanmaz. Kendi isteğiyle
ayrılan herkes 24 saat hiçbir aileye katılamaz; yayıncının 90 günlük kuralı ayrıca sürer. Aileden çıkarılan beklemez.
Yanlışlıkla başka aileye girip çıkan biri için yönetim bu beklemeyi panelden kaldırabilir: Kullanıcılar'da kişinin
satırında "Aile beklemesi" ve "Sıfırla" (gerekçe zorunlu, denetim kaydında eski tarihler kalır; 15 Ara 2026).
Davet kodu 8 harf ve rakamdır, 7 gün geçerlidir, yenisi alınınca eskisi biter; Aileler'de arama kutusuna yazılır.

**Rütbeler.** Aile Reisi (1), Reis Yardımcısı (2), Aile Yöneticisi (5), Kıdemli Üye (sınırsız), Aile Üyesi. Herkes
yalnızca kendi rütbesinin altındakiler için karar verir: altındakine, kendi rütbesinin altında bir rütbe verir ve
altındakini çıkarabilir. Kim neyi yapabilir Canlı ayarlar › Aile yetkileri'nden değişir; varsayılanlar: aileyi düzenleme
ve rütbe verme Reis Yardımcısı ve üstü, duyuru, başvuru, davet, çıkarma ve yönetim kayıtları Aile Yöneticisi ve üstü,
davet kodu Kıdemli Üye ve üstü. Çıkarırken gerekçe seçilir; gerekçe çıkarılana ve yönetim kayıtlarına gider, ailenin
herkese açık geçmişine gitmez.

**Reislik ve dağıtma.** Reis aileyi devretmek için birine teklif yapar; o kişi 48 saat içinde kabul ederse reis olur,
eski reis kontenjanı olan en yüksek rütbeye iner. Kabulsüz devir yok. Reis, başkaları ailedeyken aileden ayrılamaz:
önce devreder ya da dağıtır. Dağıtmak için ailenin adı yazılır; üyelere haber gider, aile 72 saat sonra kapanır ve
bu sürede Reis vazgeçebilir. Kapanan aile silinmez, arşivde kalır; odalar sahiplerinde kalır. Reis hesabını silerse
en kıdemli üye vekil olur ve panelde "Liderlik sorunları"na düşer; yönetim panelden reis atar.

**Ekranlar.** Aileler (Keşfet: Sana önerilen, Haftanın, Yükselen, Yeni kurulan, Arkadaşların; ad, Aile ID ya da davet
koduyla arama; davetler; reislik teklifi), Aile kur, ailenin sayfası (profil, katılım ve koşullar, üyeler), Aile
Merkezi (kapak ya da ailenin rengi, arma, seviye, bu hafta, sekiz kısayol, duyuru, kurallar), Üyeler (rütbe grupları ve
kontenjanlar, başvurular ve notları, davet ve davet kodu), Aile ayarları (profil, görünüm ve kapak, katılım ve koşullar,
duyuru, dağıtma), Aile geçmişi. "Haftalık aile bonusu (tahmini)" yazısı kaldırıldı; sunucu eski uygulamalara sıfır
gönderir.

**Panel › Aileler.** Genel bakış (toplam ve aktif aile, yeni aile, ailedeki kişi, günlük ve haftalık aktif kişi,
ayrılma oranı, kısıtlı ve askıda aile, bekleyen dağıtma, liderlik sorunu, açık aile odası, "Şimdi say"), aileler
listesi (arama, durum, "Yalnız sorunlu"), aile penceresi (profil, üyeler 8 haneli ID ile, geçmiş, devir), durum
değiştirme (kısıtlı: listelerde yok ve yeni üye almaz; askıda: sohbet ve değişiklikler de kapalı; gerekçe ve isteğe
bağlı bitiş), içerik düzeltme, reis atama. Durum ve içerik "Şikâyetler" yetkisiyle, diğerleri "Kullanıcılar" yetkisiyle.
Her değişiklik denetim kaydına yazılır.

## Bilerek bu fazda olmayanlar

Aile seviyesi ve kapasite hâlâ hediye gücüyle hesaplanır (yeni seviye sistemi Faz 3). Sıralama, görevler ve sandıklar
bugünkü gibidir (Faz 3–5). Reisin 15/30/45 gün hareketsizlik süreci yok; panel yalnızca 15 gündür görünmeyen reisi
uyarı olarak gösterir. Dağıtma için kimlik yeniden doğrulanmıyor (uygulamada şifreli giriş yok); ailenin adını yazmak
isteniyor. Aile sohbeti yenilikleri Faz 2'dedir.

## Eski uygulamalar

Bugünkü adresler ve alanlar aynen sürer. Yeni rütbeler eski uygulamaya eski üç rol adıyla gider (Reis Yardımcısı
"Yardımcı", Yönetici ve Kıdemli "Üye"); yalnız davetle ya da kapalı aile eski uygulamada "onay gerekir" diye görünür ve
katılmak isteyen sunucunun cümlesini okur. Eski uygulamanın "Liderliği devret" düğmesi bir devir teklifi gönderir ve
"teklif gönderildi" cümlesiyle döner. Kurma koşulları eski uygulamada da sunucuda denetlenir.

## Ayarlar ve geri alma

Bütün sayılar Canlı ayarlar › Aile ve Aile yetkileri'ndedir (ücret, koşullar, bekleme, kontenjanlar, devir ve
dağıtma süreleri, davet kodunun ömrü, yetkiler, rütbe adları, kategoriler). Veritabanı değişikliği (`146_family_core`)
yalnız ekleme yapar. Listeler her dakika sayılan özetten okunur (`family_stats`); en yeni 300 aile hatası ve her
açılışta yapılan ağır toplama böylece kalktı.
