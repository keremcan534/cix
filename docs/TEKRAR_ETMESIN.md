# Tekrar etmesin

Sahiplerin bir kereden fazla söylemek zorunda kaldığı istekler. Bir ekrana ya da özelliğe dokunmadan önce ilgili satırı
oku; değişiklik bunlardan birini bozuyorsa iş bitmemiştir. Sahipler bir şeyi ikinci kez söylerse buraya bir satır eklenir;
kararı değiştirirlerse satır da değişir. Kişi, ajans ya da oda bilgisi yazılmaz.

## Her ekranda

- Kural bir yerde değil, göründüğü her yerde uygulanır: sayıların "k" kısaltması, erkeklerde pembe olmayan renkler, adlar.
- Koyu ve açık modda ayrı ayrı bakılır.
- İkon, kart ve yazı yanındakinden büyük olmaz.
- Yan yana duran rozetler aynı kalıptan çıkar (31 Aralık 2026): aynı çerçeve, aynı yükseklik, aynı hiza. İçi boş duran
  rozet daraltılır, kenarında boşluk kalmaz.
- Sunucu kimliği hiçbir yerde görünmez, paylaşılan bağlantıda da.
- Aynı şeyin tek adı olur. "Binek" yok, adı Giriş efekti.
- Hediyeler, emojiler ve Çarşı geç yüklenmez, katalog büyüse de ([`HIZLI_YUKLEME.md`](HIZLI_YUKLEME.md)). Uzun liste
  ekranda olmayanları çizmez, önbelleğe sığmayan resim eklenmez.
- Yazının son kelimesi kaybolmaz: "iyi akşamlar" yazan balon "iyi" diye görünmez (Android).
- Özel mesajlar silinmiş gibi görünmez (2 Ocak 2027): telefon son mesajları tutar, sohbet yukarı kaydırıldıkça eskiler sunucudan
  gelir; telefonda yeri kalmayan sohbet listeye geri döner. Kişinin kendi sildiği mesaj ve sohbet geri gelmez.

## Şikâyet

- **Boş şikâyet gelmez.** Şikâyet eden, karşı tarafın yazdığı satırları listede görüp seçer; satır yoksa açıklama ya da
  ekran görüntüsü gerekir. Şikâyetin açıldığı her yerde (oda, profil, sohbet, görüşme) aynıdır.
- Sistemin gönderdiği otomatik mesaj ve uygulamanın yazdığı oda adı panelde kanıt gibi görünmez.
- Otomatik mesajı alan kişiye "otomatik mesaj" yazısı gösterilmez; bu işaret yalnız panelde.

## Oda

- Oda sesini kapatan kişide ses kapalı kalır: arka plana gidip dönünce de, bağlantı yenilenince de. Başka odaya geçince
  ses gelir.
- Dış arama (telefon, WhatsApp) yanıtlanınca odadaki mikrofon kendi kapanır, arama bitip odaya dönünce kendi açılır. Arama
  sırasında kimse odadan, mikrofondan ya da uygulamadan düşmez. Arama sürerken
  oda sesi o telefonda susar, bitince aramadan önceki düzeyiyle döner. Uygulama içi arama kuralı ayrıdır, ona dokunulmaz.
  Boş görünen mikrofona herkes oturur, "telefon görüşmesinde" uyarısı çıkmaz; aramadan dönen, koltuğu doluysa boş bir
  mikrofona geçer, oturan kalkmaz.
  Oyun arama değildir: oyun oynarken odanın sesi susmaz, mikrofon kapalı kalmaz.
  Android'de ekrandaki uygulama mikrofonu alır: Similar Club ekrandayken başka uygulama yüzünden oda susmaz.
- Odada açık kamera uygulamadan çıkınca ve dış aramada (WhatsApp, normal arama) kapanmaz; yalnız arama yokken ekran
  kilitlenince kapanır, kilit açılınca gelir. Kapalı kamera kendiliğinden açılmaz ([`KAMERA_ARKA_PLAN.md`](KAMERA_ARKA_PLAN.md)).
- Mikrofon düğmesi açık görünüyorsa ses odaya gider, kapalı görünüyorsa gitmez. Açılamayan mikrofon ekrandayken
  kendiliğinden yeniden denenir, arka planda asla. Bunun için ekrana durum yazısı konmaz.
- Odadayken sesli mesaj dinlenir, odadan çıkmak gerekmez: çalarken o telefonda oda susar ve mikrofon durur, bitince ikisi de
  eski hâline kendiliğinden döner. Müzik ve video odayı susturmaz.
- Odadayken sesli mesaj ve ses tanıtımı kaydedilir, odadan çıkmak gerekmez (1 Ocak 2027): kayıt boyunca oda o telefonda
  susar, mikrofonu odaya kapanır, koltuk kalır; kayıt nasıl biterse bitsin ikisi de eski hâline döner. Kapalı mikrofon
  açılmaz, kayıt sırasında susturulan ya da indirilen kişininki de. Kayıt yasağı yalnız görüşmede sürer.
- Uygulamadan çıkınca oda mikrofonu kapanmaz, iPhone'da da: açık mikrofon arka planda ve ekran kilitliyken odaya gider. Onu
  yalnız kişinin kendisi, oda yönetimi, yanıtlanan bir arama ya da dinlenen/kaydedilen sesli mesaj kapatır; Android'de bir de
  mikrofonu kullanan başka uygulama. iPhone başka uygulamanın kayıt yaptığını söylemez: WhatsApp'a kaydedilen sesi oda
  duyar diye her çıkışta kapatmak denendi (30 Aralık 2026), sahip istemedi.
- Müziğe dokunan bir iş ses ayarlarını bozmaz. Herkes müzik listesinde yalnız kendi eklediğini görür.
- Çalma listesi telefondaki şarkılara kısayoldur: en çok 200, çalınca ya da oda kapanınca silinmez, sunucuda yer tutmaz.
  Müzik penceresinde yer şarkı listesinindir (31 Aralık 2026): telefon sesi başlıkta simge, ses çubukları hoparlör
  simgesiyle açılır ve kapalı gelir. Android ve iPhone'da aynıdır. Müzik penceresinin görünüşü istenmeden değiştirilmez. Müzik çubuğunda çalan kişinin adı hep görünür; yer yetmezse
  şarkının adı kısalır.
- Ajans sahibi 60 dakika kuralıyla mikten düşmez, 1. koltukta da.
- Odadan çıkmış kişinin kartında oda yöneticisi için Yönet durur.
- Oyun masası açıkken kazanan bandı odanın üstünde kalır, masanın altına inmez; ilk mikrofon sırası görünür.
- Ajansta kişi seçtiren liste (Ekip › Ekibe ekle) bütün yayıncıları kapsar, ID ve adla aranır; silinmiş hesap çıkmaz.
- Kişi kartında önce Cömertlik, sonra Yankı gelir.
- Hemen Tanış kartı erkeği rahatsız etmez (31 Aralık 2026): odadayken ve aramadayken çıkmaz, isteyen gülen yüzden kapatır; günlük
  sınır konmaz (sahipler: "istemeyen kapatsın"). Yayıncının çağrısı erkeğin ücretsiz hakkından gitmez, kart dakika ücretini yazar. Uygulaması kapalı olana bildirim gitmez; bildirim ancak kartın sonucu görülünce konuşulur.

## Panel

- Bir kişiyle ilgili her şey kişi kartının sekmelerindedir; başka sayfaya dağıtılmaz.
- Pencerenin dışına tıklamak yazılanları sildirmez.
- "Kapat" denince özellik silinmez, panelden açılıp kapanır.
- Listeleyen sayfa, listelediğini ekletir, düzeltir ve çıkartır da.
- **Düzenle, Yeni ekle ile aynı penceredir.** Uygulamayla gelen eski ürünlerde de tek alan eksik olmaz, en çok da
  Mağaza'da. Yeni ekleme formuna konan her alan eski ürünün Düzenle'sine de konur.
