# Aile — Faz 2 (sosyal)

Sahiplerin "Master Family System v1.0" şartnamesinin ikinci fazı: aile sohbeti, Aile Asistanı, aile odaları, bildirim
tercihleri ve profildeki aile. Plan: [`AILE_SISTEMI_PLAN.md`](AILE_SISTEMI_PLAN.md); ilk faz:
[`AILE_FAZ1.md`](AILE_FAZ1.md). Ekran görüntüleri: [`aile-faz2/`](aile-faz2/).

## Ne değişti

**Aile sohbeti.** Mesaja uzun basınca: Yanıtla, Sabitle, Sil, Sohbette sustur, Profili gör (yalnız yapabileceği
görünür). Yanıt, alıntılanan mesajla birlikte görünür. "@" yazınca ailedeki kişiler çıkar; seçilen kişi etiketlenir,
mesajı altın çerçeveyle görür ve (bildirimi kapalı değilse) bildirim alır. "+" düğmesiyle fotoğraf, sesli mesaj (en
çok 60 saniye), kendi açık odasını paylaşma (oda kartı, "Katıl") ve aileden birine hediye. Silinen mesajın yerinde
"Bu mesaj silindi" yazar. Gün başlıkları (Bugün, Dün, tarih) ve 100'den eski mesajlar için "Daha eski mesajlar".
Yeni mesajlar canlı hatla bir saniye içinde gelir; 4 saniyede bir sorma, hat kopuksa sürer.

**Duyurular ve sabitler.** Duyuru yetkisi olan (varsayılan Aile Yöneticisi ve üstü) yazarken megafona basar: mesaj
"Duyuru" kartı olur, sohbetin üstüne sabitlenir ve aileye bildirim gider. Üstte en çok 3 sabit mesaj durur (Canlı
ayarlar › Aile › `family_pins_max`); yenisi gelince en eskisi iner. Sabit şerite dokununca sıradakine geçer.
Ailenin sayfasındaki "Duyuru" en son duyurudur.

**Silmek ve susturmak.** Herkes kendi mesajını siler. Başkasınınkini, Aile yetkileri › "Sohbette susturma ve silme"
(`family_perm_chat`, varsayılan Aile Yöneticisi) olan ve yazandan yüksek rütbeli kişi siler; aile geçmişine yazılır.
Aynı yetkiyle, kendinden düşük rütbeli birini 1 saat ile 7 gün arası sohbette susturur (`family_mute_max_hours`, 168).
Susturulan okur ama yazamaz; ekranda ne zamana kadar olduğu yazar. Bu, platformun kendi susturmasından ayrıdır.

**Aile Asistanı.** Sohbette mor kartlarla konuşur: yeni üyeye hoş geldin, rütbe yükselmesi, yeni reis, yeni seviye,
haftanın özeti (Pazartesi, aktif üye ve sıra), ailenin yıl dönümü. Dağıtma ve vazgeçme gri sistem satırı olarak
görünür. Her tür Canlı ayarlar › Aile Asistanı'ndan kapatılır (`family_assistant_off`) ve sözleri değiştirilir
(`{ad}`, `{rütbe}`, `{seviye}`, `{kapasite}`, `{aktif}`, `{sıra}`, `{yıl}`; bilinmeyen yer tutucu kaydedilmez).
Seviye, haftalık özet ve yıl dönümü üyelere bildirim de gönderir.

**Aile odaları.** Aile Merkezi'nde "Aile odaları" kartı: bağlı odalar ve reisin açık odası, içindeki kişi sayısı,
"Gir". Yetkisi olan (`family_perm_rooms`, varsayılan Aile Yöneticisi) kendi açık odasını üç türden biriyle bağlar:
Aile odası (herkes girer), Yalnız üyelere (yalnız aile üyeleri ve odanın kendi yöneticileri girer; sunucu ses
anahtarını vermez) ya da Etkinlik odası. Bir oda tek aileye bağlanır. Bağlayan, odanın sahibi ya da bağlayandan yüksek
rütbeli yetkili, odaya basılı tutarak aileden çıkarır; oda kapanmaz. Odalar listesinde bağlı odanın çipinde ailenin
etiketi ve adı ("[GECE] Gece Kuşları"), yalnız üyelere açık odada kilit görünür. Aile odası, oda sıralamasına bir şey
katmaz.

**Bildirimlerim ve profilim (Aile ayarları).** Herkes kendi seçer: aile sohbeti bildirimi (Her mesaj · Beni
etiketleyince · Kapalı; varsayılan "Beni etiketleyince"), Duyurular, Aile Asistanı, "Profilimde ailemi göster".
Kapalıyken başkaları profilinde aileyi görmez (kendisi görür).

**Profil ve Merkez.** Profildeki aile rozetinde etiket, rütbe ve aile seviyesi. Aile Merkezi'nde "Sohbet" kutusunda
okunmamış mesaj sayısı.

**Panel › Aileler › aile penceresi › Sohbet** (Şikâyetler yetkisi): sohbetin tamamı (silinenler de, kimin ne zaman
sildiği), fotoğraflar ve sesli mesajlar açılır; "Sil" gerekçe ister, aile "Bu mesaj silindi" görür, denetim kaydına ve
ailenin yönetim kayıtlarına yazılır. Geçmiş'te susturma, sohbetten silme ve oda bağlama satırları Türkçe.

## Eski uygulamalar

Eski uygulama sohbeti eskisi gibi okur: yalnız bir kişinin yazdığı ve silinmemiş mesajlar, alanları aynı. Fotoğraf,
sesli mesaj ve oda onda "📷 Fotoğraf", "🎤 Sesli mesaj", "🎙️ Oda adı" yazısıyla görünür; Asistan satırlarını görmez.
Canlı hattaki sohbet olayı yalnız bunu isteyen yeni uygulamaya gider (`?family=1`); eski uygulama her aile
mesajında her şeyi yeniden okumaz. Eski uygulamanın gönderdiği mesaj, susturma ve askı kurallarına aynen uyar.

## Dikkat

- **Basılı tutunca bahset** (27 Aralık 2026, sahiplerin isteği): aile sohbetinde ve ajans sohbet grubunda birinin profil
  fotoğrafına basılı tutunca adı mesaja "@Ad" olarak yazılır; dokunmak eskisi gibi profili açar. "@" listesi artık en çok
  30 kişi gösterir ve süslü harfle yazılmış adları düz harfle de bulur (odadaki liste de öyle). Elle tam yazılan "@Ad" da
  etiketler. Kural `app/src/lib/room-mention.ts`, liste `app/src/components/mention-picks.tsx`.
- **@etiket ve iletişim filtresi:** filtre her "@kelime"yi sosyal medya hesabı sayıyordu; aile sohbetinde ailedeki
  kişilerin adları artık hesap sayılmıyor ("@Elif Şahin selam" gider), aile dışı "@hesap" yine reddedilir.
- **Sesli mesaj ve fotoğraf depolama ister** (R2): depolama kapalıysa "Sesli mesaj şu an gönderilemiyor" der.
  Sesli mesaj sunucuda yeniden okunur, süresi ölçülür; Canlı ayarlardaki süreden uzunsa silinir ve reddedilir.
- Bildirim varsayılanı "Beni etiketleyince": kalabalık ailede her mesaj herkese bildirim göndermesin diye.

## Veriler

Göç `147_family_social` yalnız ekler: mesaja tür, yanıt, medya, oda, etiketler, sabit ve silinme alanları;
`family_reads` (nereye kadar okudum), `family_mutes`, `family_prefs`, `family_rooms`; `family_stats`'a seviye, hafta,
gün. Bunlar "Verilerimin kopyası"nda; hesap silinince okuma, tercih ve susturma kayıtları ve kişinin odalarının aile
bağları silinir.
