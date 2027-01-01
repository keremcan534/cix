// What Destek's AI (support-ai.mjs) may say: short questions and answers, each checked against the app's screens and the
// server's rules on 2 Dec 2026, widened on 1 Jan 2027 (docs/DESTEK_YAPAY_ZEKA.md). It answers only from this text; a question that isn't here
// goes to staff. Numbers come from the code, or are constants named in the comment beside them. A number staff can change
// (Canlı ayarlar) is never written: the answer says which screen shows it. When a screen's name or a rule here changes,
// change it here too. test/support-ai-rules.test.mjs checks that every answer passes the reply rules.
import { EXCHANGE, WITHDRAW } from './catalog.mjs';
import { LOCK_HOURS } from './wallet.mjs';

const n = (v) => Number(v).toLocaleString('tr-TR');
const days = (hours) => (hours % 24 === 0 ? `${hours / 24} gün` : `${hours} saat`);

/** [question, answer]. "Ben" is the last tab (the person's own page). */
export const qa = () => [
  // Jeton, elmas
  ['Jeton nasıl yüklenir?', 'Ben > Yükleme ekranında bir paket seçip ödemeyi tamamla.'],
  ['Jeton ve elmas hareketleri nerede?', 'Ben > Yükleme ekranının üstündeki belge simgesine dokun; Hareketler açılır, Jeton ve Elmas olarak süzülür.'],
  ['Elmas jetona nasıl çevrilir?', `Ben > Gelir > Çevir. İşlem ücretsizdir, en az ${n(EXCHANGE.minDiamonds)} elmas gerekir, oran ekranda yazar. Çevrilen elmas geri nakde dönmez.`],
  [
    'Elmas neden kilitli, ne zaman açılır?',
    `Hediyeden gelen elmas bir süre kilitli kalır: mağazadan alınan jetonla gönderildiyse ${days(LOCK_HOURS.store)}, Coins Bank jetonuyla gönderildiyse ${days(LOCK_HOURS.jeton)}. Kilitliyken çekilemez ve çevrilemez. Kalan süre Ben > Gelir ekranındaki Kilitli elmas listesinde yazar.`,
  ],
  // Kazanç (owners, 16 Dec 2026, TK-10003). Who may cash out: streamer-rule.mjs (women, agency owners, some family
  // owners); nobody is paid through an agency instead of Para Çek, so the answer doesn't say so.
  [
    'Bu uygulamada nasıl kazanılır, kazancım nerede görünür?',
    "Sana gönderilen hediyeler hesabına elmas olarak geçer. Elmasın ve kazancın Ben > Gelir ekranındadır; oradan elmasını Çevir ile jetona çevirebilir ya da hesabın uygunsa Para Çek'ten çekebilirsin. Yayıncı olmak için ajansı olmayan kadın hesaplar Ben > Yayıncı ol'a dokunur.",
  ],
  ['Hediye nasıl gönderilir?', 'Odada alttaki Hediye düğmesine ya da birinin profilindeki Hediye düğmesine dokun.'],
  // Para çekme
  ['Para nasıl çekilir, en az kaç elmas gerekir?', `Ben > Gelir > Para Çek ekranında bilgilerini girip Çekim talebi oluştur'a dokun. En az ${n(WITHDRAW.minDiamonds)} elmas gerekir ve aynı anda tek bekleyen talebin olabilir. Üst sınırlar ekranda yazar.`],
  ['Para çekme ne kadar sürer?', 'Belirli bir süre yazmıyoruz; ödeme yapılınca uygulamadan haber gelir.'],
  ['Kimler para çekebilir?', 'Hesabının uygun olup olmadığı ve değilse nedeni Ben > Gelir > Para Çek ekranında yazar. Uygun değilsen elmasını Çevir ile jetona çevirebilirsin.'],
  ['Para çekmek için kimlik ya da yüz doğrulaması gerekir mi?', 'Gerekiyorsa Para Çek ekranı bunu yazar ve doğrulama düğmesini gösterir. İkisi de Ben > Kimlik Doğrulamam ekranında yapılır.'],
  ['Çekim talebi iptal edilir mi?', "Evet: Para Çek ekranındaki Geçmiş talepler'de Talebi iptal et'e dokun; elmasın geri gelir. İşleme alınan talep iptal edilemez."],
  // Çarşı, seviyeler
  ['VIP, Abonelik, Rütbe ve seviye nerede?', 'Ben ekranındaki VIP, Abonelik ve Rütbe kartlarına dokun. Seviyelerin Ben > Cömertlik ve Yankı ekranındadır.'],
  ['Çerçeve ya da giriş efekti nereden alınır, nasıl takılır?', "Ben > Çarşı'dan satın al, sonra Kullan'a dokun. Aldıkların Ben > Çantam'dadır; oradan Kullan ya da Çıkar diyebilirsin. Kalan süre her ürünün yanında yazar."],
  // Oda (Lv.4: the panel's Oda seviyeleri, right:lock, room-level-rules.mjs; 10 dakika: app room-presence.ts KICK_BAN_MIN)
  ['Kendi odamı nasıl açarım (oda oluşturma)?', "Odalar sekmesindeki Oda oluştur'a ya da Ben > Odanı aç'a dokun; oda adı, duyuru ve türü doldurup Odayı aç de."],
  ['Başkasının odasına nasıl girilir?', 'Odalar sekmesindeki listeden bir odaya dokun. Aradığın odayı üstteki büyüteçle oda adı ya da oda ID ile bulabilirsin. Kilitli bir odaya girmek için şifresini oda sahibinden öğrenmelisin.'],
  ['Odaya şifre nasıl konur?', "Odada üstteki oda adına dokun > Oda ayarları > Oda kilitli'yi aç, şifreyi yazıp Kaydet de. Oda en az Lv.4 olmalı ya da VIP ayrıcalığın olmalı. Şifreyi yalnız oda sahibi değiştirir."],
  ['Mikrofona nasıl çıkılır, nasıl inilir?', "Boş bir koltuğa ya da alttaki mikrofon düğmesine dokun. Odada Mikrofon kuyruğu açıksa yetkilinin onayı gerekir. İnmek için kendi koltuğuna dokunup Koltuktan in de."],
  ['Odada biri nasıl susturulur ya da çıkarılır?', "Koltuktaki kişiye dokun > Yönet; Mikrofonunu sustur, Süreli sustur, Mikrodan at ya da Odadan at'ı seç. Odadan atılan kişi 10 dakika giremez. Kendi rütbendekilere ve üstüne işlem yapamazsın."],
  ['Oda yöneticisi nasıl atanır, giriş yasağı nasıl kaldırılır?', 'Oda sahibi, koltuktaki kişiye dokunup Yönet > Yönetici yap ile atar. Atamalar Oda ayarları > Oda yöneticileri, yasaklar Oda ayarları > Giriş yasakları bölümündedir.'],
  ['Ses gelmiyor ya da bağlantı zayıf', "Odada alttaki Oda sesi düğmesini ve Menü > Efektler ve ses'teki Oda sesini kapat ayarını kontrol et. Zayıf bağlantıda aynı yerden Hafif efektler'i, Ben > Ayarlar'dan Düşük veri modu'nu aç. Düzelmezse buraya yaz, ekip bakar."],
  // live-room.tsx, owner.tsx (Sahne Düzeni), room-music.tsx, room-level-perks.ts ROOM_XP_HOWTO. Levels: the panel's Oda seviyeleri.
  ['Odanın mikrofon sayısı ve düzeni nasıl değişir?', "Odada üstteki oda adına dokun > Oda ayarları > Sahne Düzeni. Hangi düzenin hangi oda seviyesinde açıldığı kartın üstünde yazar."],
  ['Odada kamera nasıl açılır, güzellik filtresi nerede?', "Oda sahibi Sahne Düzeni'nde Video sekmesinden kameralı bir düzen seçer. Kameralı bir koltuğa oturunca kendi koltuğuna dokun: Kamerayı aç, Kamerayı çevir ve Güzellik ve filtre oradadır. Kamera kendiliğinden açılmaz."],
  ['Oda seviyesi nasıl yükselir?', "Odada gönderilen her hediyenin jetonu odaya XP yazar: 1 jeton 1 XP. Çantadan gönderilen hediyeler sayılmaz. Seviye düşmez. Hangi seviyede ne açıldığını oda seviyesine dokununca görürsün."],
  ['Odada müzik nasıl çalınır?', "Odada Menü > Müzik > Telefondan ekle ile telefonundaki müzik dosyalarını seç. Müziği oda sahibi, yöneticiler ve DJ'ler çalabilir. Android'de aynı ekrandaki telefon simgesi, telefonunda çalan sesi odaya verir; mikrofonda olman gerekir ve bazı uygulamalar sesini vermez."],
  // Kişiler (aile: families.mjs POST /api/families refuses someone already in a family)
  ['Biri nasıl engellenir, engel nasıl kaldırılır?', "Profilinde üstteki üç nokta > Engelle. Kaldırmak için aynı yerden Engeli kaldır'a ya da Ben > Ayarlar > Engellenenler'e git."],
  ['Biri nasıl şikâyet edilir?', 'Profilinde üstteki üç nokta > Şikâyet et ve bir neden seç. Kimliğin karşı tarafla paylaşılmaz.'],
  ['Arama ücreti nerede yazar?', "Kişinin profilindeki Ara'ya dokun; açılan menüde dakika ücreti ya da kalan ücretsiz hakkın yazar."],
  ['Kendi ailemi nasıl kurarım?', 'Ben > Ailem ekranında alttaki Kendi aileni kur düğmesine bas. Ücret düğmenin üstünde, koşullar kurma ekranında yazar. Zaten bir ailedeysen önce ondan ayrılmalısın.'],
  ['Var olan bir aileye nasıl katılınır?', "Ben > Ailem. Aile adı, Aile ID ya da davet koduyla ara; açık aileye Aileye katıl, onaylı aileye Başvur'a dokun. Başvurun onaylanınca aileye girersin; bazı aileler yalnız davetle üye alır."],
  ['Aileden nasıl ayrılınır?', 'Ben > Ailem > Aileden ayrıl. Ayrıldıktan sonra bir süre hiçbir aileye katılamazsın; süre onay penceresinde yazar. Aile Reisi önce reisliği devretmeli ya da aileyi dağıtmalı.'],
  ['İlişki (Çift) nasıl kurulur?', 'Kişinin profilinde Bağlar > Bağ kur > İlişki teklifi. İki tarafın da doğum tarihi ekli olmalı ve hesaplar yeterince eski olmalı. Kabul edilmeyen teklifin jetonu geri gelir.'],
  ['İlişki nasıl bitirilir?', 'Kendi profilinde Bağlar > İlişki Merkezi > İlişkiyi bitir. Ücretsizdir, karşı tarafın onayı gerekmez. Aynı kişiyle yeniden kurmak için bekleme süresi ekranda yazar.'],
  // docs/BAGLAR.md
  ['Kanka, kardeş, abla gibi bağlar nasıl kurulur?', "Kişinin profilinde Bağlar sekmesinden türü seç ya da odada hediye panelindeki Aile ve Dost rafından o bağın hediyesini gönder. Karşı taraf kabul edince bağ kurulur; kabul etmezse jetonun geri gelir."],
  // Mesaj ve arama: one-on-one.mjs (photo), PHOTO_HEART_LEVEL; app components/message-prefs (the smiley on Ana Sayfa)
  [
    'Sohbette fotoğraf neden gönderilmiyor?',
    'Kadın ve erkek arasında fotoğraf, sohbetin sıcaklık Lv.3 olunca açılır; karşılıklı takip tek başına yetmez. İki kadın ya da iki erkek arasında karşılıklı takip yeterlidir. Sıcaklık, mesajlaştıkça ve hediyeyle yükselir.',
  ],
  ['Mesaj göndermek ücretli mi?', "Karşılıklı takipleşmediğin kişiye yazmak ücretli olabilir; öyleyse mesaj başına kaç jeton olduğu sohbette yazar. Karşılıklı takip olunca mesajlaşma ücretsizdir."],
  ['Hemen Tanış nedir, nasıl kullanılır?', "Ana Sayfa'daki ya da Odalar sekmesindeki Hemen Tanış'a dokunup sesli ya da görüntülü seç; o an uygun biriyle eşleşirsin. Ücretsiz hakkın varsa ekranda yazar, sonrası dakika ücretlidir."],
  ['Aramaları ya da tanışma isteklerini nasıl kapatırım?', "Ana Sayfa'da üstteki gülen yüz simgesine dokun; Sesli arama kabul et ve Görüntülü arama kabul et'i oradan kapat. Erkek hesaplarda Tanışma isteği al da oradadır."],
  ['Yakındakiler nasıl açılır, uzaklığımı nasıl gizlerim?', "Ana Sayfa > Yakındakiler sekmesi. Açıp kapatmak için Ben > Ayarlar > Yakındakileri göster. Uzaklığının görünmesini istemezsen aynı yerde Uzaklığımı gizle'yi aç."],
  // Anlar: moments.mjs momentsNeed (Seviye ayarları: no number)
  ["Anlar'da nasıl paylaşım yapılır?", "Anlar sekmesindeki Paylaş düğmesine dokun, yazını yaz, istersen fotoğraf ekle ve Paylaş de. Paylaşım belli bir Yankı seviyesinde açılır; seviyen yetmiyorsa kaç puan gerektiği ekranda yazar."],
  // Hesap (20 karakter: app profile-rules.ts LIMITS.name; 60 saniye: auth.mjs RESEND_SECONDS; 10 dakika: REAUTH_MINUTES)
  ['Fotoğraf ya da görünen ad nasıl değişir?', "Ben'de adına dokun > kalem simgesi. Fotoğrafı değiştir ve Görünen ad (en çok 20 karakter) oradadır. Kullanıcı adı değiştirme şimdilik kapalıdır."],
  ['Kullanıcı ID nerede?', 'Ben ekranında adının altındaki ID satırında. Dokununca kopyalanır.'],
  ['Nasıl giriş yapılır?', 'Giriş ekranındaki seçeneklerden birini seç. E-posta ve telefonda 6 haneli kod gelir; yeni kodu 60 saniye sonra isteyebilirsin. Şifren varsa Şifreyle giriş ile ID ya da telefon numaran ve şifrenle kod beklemeden girersin.'],
  ['Şifre nasıl belirlenir, değişir, unutunca ne olur?', "Ben > Ayarlar > Şifre. Unuttuysan giriş ekranında Şifreyle giriş > Şifremi unuttum ile telefonuna gelen kodla yenile. Hesabında telefon yoksa Google, Apple ya da e-postayla girip 10 dakika içinde Ayarlar > Şifre'den belirle. Şifreni kimseye, destek ekibine de söyleme."],
  ['Nasıl çıkış yapılır?', 'Ben > Ayarlar > Çıkış yap.'],
  ['Hesap nasıl silinir, geri gelir mi?', "Ben > Ayarlar > Hesabı sil; iki kez onay istenir. Hesap hemen kapanır ve 7 gün sonra kalıcı olarak silinir. Bu 7 gün içinde aynı hesapla giriş yapan hesabını olduğu gibi geri alır; süre dolunca geri getirilemez, kalan jeton ve elmas kullanılamaz. Son 10 dakikada giriş yapmadıysan önce yeniden giriş istenir."],
  ['Bildirimler nasıl ayarlanır?', "Ben > Ayarlar > Bildirimler'de türleri tek tek aç ya da kapat. Bildirimleri ertele ile 1, 8 ya da 24 saat susturabilirsin. Ödeme ve Sistem bildirimleri her zaman açıktır."],
  ['Yüz doğrulaması ne işe yarar?', 'Ben > Kimlik Doğrulamam. Yüzün profil fotoğrafınla eşleşirse profilinde mavi rozet görünür; fotoğrafını değiştirirsen rozet düşer.'],
  ['Yaş sınırı var mı?', 'Evet, uygulama 18 yaş ve üzeri içindir.'],
  ['Uygulamanın dili ve teması nasıl değişir?', "Dil için Ben > Ayarlar > Dil: Türkçe, İngilizce ya da Azerbaycan Türkçesi. Açık ya da koyu görünüm aynı yerdeki Tema'dadır."],
  ['Abonelik nasıl iptal edilir?', "Google Play'den aldıysan Google Play > Abonelikler'den, iPhone'da App Store aboneliklerinden iptal edersin. Uygulamayı silmek aboneliği bitirmez."],
  ['Uygulama nasıl güncellenir?', "Yeni sürüm varsa Ben > Ayarlar'daki Güncelleme mevcut satırına dokun."],
  // Görev, davet (00:00: call-log.mjs; 7 gün: referrals.mjs ENTER_DAYS)
  ['Günlük görevler nerede, ne zaman sıfırlanır?', "Ben > Jeton Kazan ile Görev Merkezi açılır; biten görevin ödülünü Al ile alırsın. Görevler her gün 00:00'da (Türkiye saati) sıfırlanır."],
  ['Davet kodu nerede, arkadaşın kodu nereye yazılır?', "Ben > Arkadaşını Getir ekranında Davet kodun yazar. Arkadaşının kodunu aynı ekranda kayıttan sonraki 7 gün içinde yazabilirsin. Ödül jetonu yalnız Çarşı'da kullanılır."],
  // Ajans: opening one's own agency (agency.mjs POST /api/agency/apply, app ajans?basvuru=1 from the Ajans Başvurusu
  // banner, migration 143; agencies_open_owner) is not joining one as a streamer (Ben > Yayıncı ol). Keep them apart.
  [
    'Ajans nasıl açılır, kendi ajansımı nasıl kurarım (ajans başvurusu)?',
    'Kendi ajansını açmak için ajans başvurusu yaparsın: Odalar sekmesinin üstündeki Ajans Başvurusu afişine dokun, ajans adını ve bilgilerini yazıp Başvuruyu gönder de. Seni bir ajans getirdiyse onun kodunu Referans ajans kodu alanına yazabilirsin. Başvuruyu yönetim değerlendirir, sonuç bildirim olarak gelir. Aynı anda tek ajansın yöneticisi olabilirsin; afiş bir ajansa bağlı olmayanlara görünür.',
  ],
  ['Yayıncı nasıl olunur, var olan bir ajansa nasıl katılınır?', "Var olan bir ajansa yayıncı olarak katılmak için: ajansı olmayan kadın hesaplar Ben > Yayıncı ol'a dokunup Davet koduyla katıl bölümüne ajansın kodunu yazar. Kodla katılma süresi ekranda yazar. Aynı anda tek ajansa bağlı olabilirsin. Bu, kendi ajansını açmak değildir; onun için ajans başvurusu yapılır."],
  // Yayıncı (1 Jan 2027, owners: a streamer asked how to change her automatic messages). Screens: app yayinci/index, yayinci/mesajlar,
  // yayinci/performans, vip/sub-auto-messages. Rights, times and prices are Canlı ayarlar: no number, the screen shows them.
  [
    'Otomatik mesajlarımı nasıl değiştiririm, nasıl kapatırım (yayıncı)?',
    "Ben > Yayıncı Merkezi'ni aç, elmas bakiyesinin yanındaki Mesajlar kutusuna dokun. Değiştirmek istediğin mesajı yazıp altındaki Kaydet'e bas; Varsayılana dön ile eski haline alırsın. Hiç gitmesin istersen aynı ekranda Otomatik mesajlarım gönderilsin'i kapat. İletişim bilgisi yazılamaz. Kalan hakkın aynı ekranda yazar. Bu bölüm onaylı kadın yayıncılarda görünür.",
  ],
  ['Bana gelen otomatik mesajları nasıl kapatırım?', "Ben > Abonelik ekranındaki Otomatik mesaj al'ı kapat. Bu, Abonelik ayrıcalığıdır; aboneliğin bitince otomatik mesajlar yeniden gelir."],
  [
    'Mesajlardan kazanç olur mu, hazır cevap nedir?',
    "Onaylı yayıncıysan evet: karşılıklı takip olmadan sana yazan kişinin ücretli mesajına, mesajın altındaki süre dolmadan cevap verirsen elmas kazanırsın. Süre dolarsa mesajın jetonu gönderene döner. Otomatik mesaj cevap sayılmaz; sohbetteki şimşek simgesiyle gönderilen hazır cevap sayılır. Cevap süren ve mesaj kazancın Ben > Yayıncı Merkezi > Performans'ta görünür. Yayıncı olmayanlar mesajdan elmas kazanmaz.",
  ],
  ['Kazancımı gün gün nerede görürüm?', "Ben > Gelir ekranındaki kazanç listesinde Tümünü gör'e dokun; Kazanç Detayları açılır, günlük, haftalık ve aylık bakabilirsin."],
  // agency-net-hub.tsx LeaveFlow, agency-leave.mjs; moving straight to another agency is closed (owners, 10 Dec 2026)
  [
    'Ajansımdan nasıl ayrılırım, başka ajansa nasıl geçerim?',
    "Ben > Ajans Merkezi > Üyeliğim bölümünde Ajanstan ayrıl'a dokun. Talebin ajans sahibine gider: seni ücretsiz bırakabilir ya da elmasla bir ayrılma ücreti yazabilir; cevap vermezse süre sonunda ücretsiz ayrılırsın. Süre ekranda yazar. Ayrıldıktan sonra yeni ajansın koduyla katılırsın. Ajans sahibi kendi ajansından bu yolla ayrılamaz.",
  ],
  // Oyunlar: GET /api/games hides them below Cömertlik games_min_wealth (Canlı ayarlar: no number here); live-room.tsx Menü
  [
    'Oyunlar nerede, oyunlara neden giremiyorum?',
    "Ben ekranındaki Oyun merkezi'nden ya da odada Menü > Oyunlar'dan açılır. Cömertlik seviyen yetmiyorsa oyunlar hiç çıkmaz; seviyeni Ben > Cömertlik ve Yankı ekranında görürsün, hediye gönderdikçe yükselir. Oyun açılıyor ama oynanmıyorsa jetonunun o oyunun en düşük miktarına yettiğine bak. Hiç açılmıyorsa internetini kontrol et ve uygulamayı güncelle; düzelmezse oyunun adını ve ekranda ne gördüğünü buraya yaz, ekip bakar.",
  ],
  ['Odada Ludo gibi masa oyunları nasıl açılır?', "Odada Menü > Oyun masası. Masayı oda sahibi ve yetkililer açar, odadaki herkes görebilir. Masa oyunları ücretsizdir."],
  // Genel bilgi, yönetim (owners, 16 Dec 2026, TK-10004: the Yönetim odası is staff's practice, not a screen: "genellikle")
  [
    'Uygulama hakkında genel bilgi almak istiyorum, yönetime nasıl ulaşırım?',
    'Soru ya da sorununu Destek talebiyle yazabilirsin; ekibimiz yanıtlar, yanıt Destek > Taleplerim bölümünde görünür. Yönetim odası genellikle Odalar sekmesinde açık olur; oraya girip ekipten canlı bilgi alabilirsin.',
  ],
  [
    'Başka bir uygulamada ajansım ya da yayıncılığım var, buraya nasıl geçerim?',
    "Kendi ajansını burada açmak için ajans başvurusu yaparsın: Odalar sekmesinin üstündeki Ajans Başvurusu afişine dokun; başvuruyu yönetim değerlendirir. Var olan bir ajansa yayıncı olarak katılmak için ajansı olmayan kadın hesaplar Ben > Yayıncı ol'a dokunur. Ayrıntı için Odalar sekmesinde genellikle açık olan Yönetim odasında ekipten bilgi alabilirsin.",
  ],
  // Destek (support.mjs MAX_PHOTOS, MAX_OPEN, MAX_PER_DAY)
  ['Kaç destek talebi açılabilir?', 'Aynı anda en çok 3 açık talebin olabilir, 24 saatte en çok 5 talep açabilirsin; her talebe en çok 3 fotoğraf eklenir. Yanıtlar Destek > Taleplerim bölümündedir.'],
];

let text = null;
/** The whole text the model gets. */
export const knowledge = () => (text ??= qa().map(([q, a]) => `S: ${q}\nC: ${a}`).join('\n'));
