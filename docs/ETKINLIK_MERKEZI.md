# Etkinlik Merkezi

Şartname: kullanıcının gönderdiği "SimilarClub — Etkinlik Merkezi" belgesi (19 bölüm, 5 aşama). Sahibin kararları: önce Aşama 1–3, sonra Aşama 4; odadaki eski "Oda etkinlikleri" listesi yeni sisteme geçer; her oda sahibi başvurabilir (oda seviyesi şartı Canlı ayarlar'dan yükseltilebilir). Aşama 1–4 yapıldı; Aşama 5 kaldı.

## Bu adımda yapılanlar (Aşama 1–3)

| Şartname | Durum | Nerede |
|---|---|---|
| 2. Erişim: Odalar sekmesindeki takvim, odanın içi, bildirim | ✅ | Odalar › takvim düğmesi; oda menüsü › Etkinlikler; `/?etkinlik=ID` bağlantısı ve bildirime dokunma |
| 2. İki sekme: Etkinlik Alanı, Odamın Etkinlikleri | ✅ | `components/events/event-center.tsx` |
| 3. Kartlar (kapak, ad, tür, düzenleyen, oda, zaman, durum, katılım, kapasite) | ✅ | `components/events/event-card.tsx` |
| 3.1 Filtreler (durum, tür, zaman, sıralama, takip ettiğim odalar), birlikte çalışır | ✅ | Tarih seç (takvimden gün) sonraya kaldı; Bugün/Yarın/Bu Hafta/Şu An var |
| 3.2 Arama (ad, oda, düzenleyen, tür), yazdıkça | ✅ | 300 ms bekleyip sunucuda arar |
| 4. Detay sayfası ve duruma göre düğmeler | ✅ | `event-detail.tsx`. "Paylaş" ve hatırlatma anahtarı Aşama 4'te eklendi |
| 5. Başvuru formu, taslak, inceleme, ret gerekçesi, yeniden gönderme | ✅ | `event-form.tsx`; kapak 16:9 kesilip yüklenir |
| 6. Yetkiler | ✅ | Başvuru: oda sahibi ve odanın Süper Yöneticileri (26 Aralık 2026). Düzenleme/iptal: oda sahibi hepsini, Süper Yönetici yalnız kendi girdiğini. Başlat/bitir: sahip ve Süper Yönetici. Katılımcıları görme: oda yöneticileri. Onay/ret/kaldırma: platform yöneticisi |
| 7. Rezervasyon (kimlik, açık mı, kapasite, mükerrer, iptal) | ✅ | Bekleme listesi için `waiting` durumu ayrıldı, açılmadı; ücretli rezervasyon yok |
| 9. Canlı oda: başlık, süre, katılımcı, tema, bitiş, oda kapanınca bitme | ✅ | `components/events/room-events.tsx`; sunucuda her 30 sn kontrol |
| 10. Tema ve efektler, kapatılabilir | ✅ | 12 tema (aşağıda "Etkinlik görünümü"), oda seviyesiyle açılır; "Efektleri kapat" ve "Animasyonları azalt" efekti kapatır. Görseller: GORSEL_URETIM_LISTESI § 20 |
| 11. Odamın Etkinlikleri: başvuru, inceleme, yaklaşan, süren, biten, iptal | ✅ | Ayrıca "Yer ayırttıklarım" |
| 12. Kurallar: aynı saatte tek etkinlik, kapasite, geç başlatma yaptırımı | ✅ | Tolerans, süre, kapasite, ihlal sınırı ve kısıt Canlı ayarlar › Etkinlikler'de |
| 15. Yönetim paneli: kuyruk, onay, ret, kaldırma, arama, türler, kurallar | ✅ | Yönetim › Etkinlikler; kurallar Canlı ayarlar'da; tema atama türün varsayılan teması olarak |
| 16. Sunucu durumu belirler, tekrar başlatma/rezervasyon engelli | ✅ | Odada tek süren etkinlik veritabanı düzeyinde zorunlu |
| 17. Güvenlik | ✅ | Yetkiler sunucuda; metinler iletişim filtresinden geçer; her işlem kayıtlı |

## Aşama 4 (bu adımda)

| Şartname | Durum | Nerede |
|---|---|---|
| 8. Hatırlatmalar: 1 saat ve 15 dk önce, başlarken | ✅ | Yer ayırtmış kişiye bildirim (açık uygulamaya da gider) ve Similar Ekibi'nde kişisel not. Sunucunun etkinlik kontrolü (`sweepEvents` › `remindEvents`) gönderir; elle başlatınca başlangıç hatırlatması hemen gider |
| 8. Hangi hatırlatmalar gider | ✅ | Canlı ayarlar › Etkinlikler › Hatırlatmalar (`event_reminders_off`); varsayılan üçü de açık |
| 8. Kişi tercihi | ✅ | Bir etkinlik için: detay ekranında "Bu etkinliği hatırlat". Tüm etkinlikler için: Ayarlar › Bildirimler › Etkinlik hatırlatmaları (canlı sürümde sunucuda tutulur) |
| 8. Aynı hatırlatma iki kez gitmez | ✅ | `event_reminders_sent` (etkinlik, kişi, tür, başlangıç saati benzersiz): yeniden başlatma ya da aynı anda iki kontrol çift göndermez; saati değişen etkinlik yeni saati için yeniden hatırlatılır. Sonradan yer ayırtana geçmiş zamanın hatırlatması gitmez (40 dk kala ayırtan yalnız 15 dk ve başlangıç hatırlatmasını alır) |
| 8. İptal bildirimi | ✅ | Bildirim vardı; artık Similar Ekibi'nde gerekçeli kişisel not da var (oda kapanınca, iptal, yönetim kaldırınca) |
| 13. Paylaş: telefonun paylaşım ekranı | ✅ | Detay › Paylaş › Diğer uygulamalarla paylaş: kısa metin, `similarclub://?etkinlik=ID` ve web bağlantısı; uygulama Odalar'da `?etkinlik=` okuyup etkinliği açar |
| 13. Arkadaşına gönder | ✅ | Odayı paylaşır gibi takip ettiğin ya da mesajlaştığın kişiye mesaj. Mesaj etkinliği taşır (`messages.event_id`); yeni uygulama etkinlik kartı çizer, eski uygulama metni gösterir (metinde bağlantı yok, ad Etkinlik Alanı'nda aranır) |
| 13. Bağlantıdan açılan kaldırılmış/bitmiş etkinlik | ✅ | "Yayından kaldırıldı" (gerekçeyle), "Etkinlik iptal edildi", "Etkinlik sona erdi · N katılımcı"; görülemiyorsa "Etkinlik açılamadı" |
| 14. Raporlar | ✅ | Oda sahibi: Odamın Etkinlikleri › Etkinlik raporu (yalnız kendi odaları, oda seçilebilir). Yönetim: Yönetim › Etkinlikler › Rapor (tüm odalar). 7 / 30 / 90 gün |
| 2. Profilde etkinlik geçmişi | ✅ | Ben › Etkinliklerim: merkezi Odamın Etkinlikleri'nde açar (yer ayırttıklarım, geçmiş ayırtmalarım, odalarımın etkinlikleri) |

**Rapor nasıl sayar:** dönemde başvurusu yapılan ya da başlangıç saati gelen etkinlikler (taslaklar sayılmaz). Etkinlik, onaylanan (incelemede onay almış; sonra iptal edilse de), reddedilen, iptal edilen, yer ayırtma (iptal edilenler hariç), katılımcı (odada bulunan herkes), katılım oranı (biten etkinliklerde yer ayırtıp gelen / yer ayırtan), ortalama katılım (başlayan etkinlik başına), en çok katılım alan 5 tür, nasıl bitti (düzenleyen, süre, oda kapandı, başlatılmadı, yönetim) ve dönemdeki son 20 başlangıç/bitiş kaydı.

## Katılım ödülü (Çantam)

Sahibin isteği (17 Kasım): etkinliklerden kazanılan çerçeve, giriş efekti, sohbet balonu, ses dalgası kişinin Çantam'ına gelsin ([`CANTA.md`](CANTA.md)).

- **Kim bağlar:** yalnız yönetim, panelde **Duyuru ve etkinlik › Etkinlikler** › etkinliğin satırında **Ödül** (yetki `app.events`). Oda sahibi ödül veremez (bedava eşya platformun kararı).
- **Ne:** bir çerçeve, giriş efekti, sohbet balonu ya da ses dalgası; isteğe bağlı gün (boş: Çarşı'daki süresi).
- **Ne zaman değişir:** taslak, incelemede, yaklaşan ya da süren etkinlikte; bitince değişmez.
- **Kim alır:** etkinlik sürerken odaya giren herkes (katılımcı sayısına giren; başlatan da). Kısa süre girip çıkan da alır.
- **Ne zaman:** etkinlik bitince (düzenleyen bitirince hemen, süre dolunca ya da oda kapanınca birkaç saniye içinde). Kişi Similar Ekibi'nde "Etkinlik ödülü" notu ve bildirim alır.
- Herkes bir kez alır; sunucu yeniden başlasa da ikinci kez verilmez. Yayından kaldırılan ya da hiç başlamayan etkinlik ödül vermez.
- Uygulamada etkinliğin sayfasında "Katılım ödülü" satırı (ne kazanılır; bitince kaç kişi kazandı). Eski APK bu satırı göstermez; ödül yine verilir, güncelleyince Çantam'da görünür.
- Teknik: `086_event_rewards.sql` (`events.reward_sku`, `reward_days`, `reward_by`, `reward_given`, `reward_done_at`), `POST /api/admin/events/reward` `{id, sku | null, days?}` (`event_log` `reward`, `audit_events` `event.reward`), `events.mjs` `rewardEvents`. Test: `server/api/test/canta.test.mjs`.

## Aralık 2026 düzeltmeleri

- **Düzenlemede tema korunur:** etkinliğin onaylandığı tema, oda seviyesi sonradan düşse de (5 Aralık'taki yeni Oda eşikleri, Seviye ayarları › Oda) düzenlemede kalır. Önceden yalnız adı ya da saati değiştirmek bile "… teması Lv.5 odada açılır" hatası veriyordu. Yeni seçilen tema yine odanın bugünkü seviyesine bakar; etkinlik başka temaya geçerse eskisine dönemez.
- **Aynı anda yapılan işlemler:** iptal, düzenleme, inceleme (onay/ret) ve yayından kaldırma, etkinliğin kaydını tutup durumuna yazmadan hemen önce yeniden bakar. Zamanlayıcı ya da "Başlat" araya girerse: başlamış etkinlik iptal edilmez ("Süren etkinlik iptal edilemez; bitirebilirsin") ve incelemeye dönmez; sahibin o sırada iptal ettiği başvuru onaylanmaz ("Bu başvuru incelemede değil"); yayından kaldırılan etkinlik başlamışsa aynı yazışta bitirilip kaldırılır (katılımcılar "geldi/gelmedi" olur), oda boşalır; o sırada odayı tutup bekleyen bir düzenlemeyle de kilitlenmez (önceden biri "Sunucu hatası" alıyordu). Önceden bu durumlarda "iptal edildi" görünen ama odada süren, bitirilemeyen etkinlikler kalabiliyordu. Oda kapanınca da yalnız başlamamış etkinlikler iptal edilir. Zamanlayıcı da "zamanında başlatılmadı" diye yalnız hâlâ onaylı etkinliği bitirir: süresi geçmiş ama henüz bitirilmemiş etkinliği sahibi tam o sırada iptal eder ya da düzenlerse, iptal edilen etkinlik sahibine ihlal yazmaz, düzenlenen başvuru incelemede canlı kalır.
- **Başvuru kısıtının bitişi Türkiye saatiyle:** sunucu UTC saatinde çalışıyor; "… tarihine kadar yeni başvuru yapamazsın" cümlesi gece 00.00–03.00 arasında biten kısıtlarda bir gün erken tarih yazıyordu. Artık Türkiye saatiyle, saatiyle birlikte yazar: "18 Aralık 2026 01:15 tarihine kadar". Uygulamanın kendi uyarısı (`GET /api/events/meta` `blockedUntil`) değişmedi.
- **Yönetim kaydı:** onay ve ret (`event.review`), yayından kaldırma (`event.remove`), tür ekleme/değiştirme (`event_category`) ve tür silme (`event_category_remove`) `audit_events`'e önceki ve sonraki hâliyle, panelden yapıldıysa panel kullanıcısıyla ve isteğin geldiği adresle yazılır. Onay, ret ve kaldırma satırı etkinliğin sahibini de gösterir (`target`).
- **Hız:** biten etkinlikler "onaylı" kaldığı için zamanlayıcı (30 saniyede bir), hatırlatmalar, oda içindeki etkinlik şeridi (`GET /api/room`) ve Odamın Etkinlikleri her seferinde bugüne kadarki bütün etkinlikleri okuyordu. `222_events_open.sql` yalnız açık etkinlikleri tutan bir dizin ekledi; hatırlatmalar önce açık etkinlikleri, Odamın Etkinlikleri önce kişinin kendi odalarının etkinliklerini okur. 200.000 geçmiş etkinlikle ölçüm: zamanlayıcının iki okuması ~60 ms'den 1 ms'nin altına, hatırlatmalar ~150 ms'den 1 ms'nin altına, 3.000 geçmiş etkinliği olan odanın şeridi 0,8 ms'den 0,05 ms'ye; Odamın Etkinlikleri ~120 ms'den (sorgu derlenince 1 saniyeyi aşıyordu) ~6 ms'ye. Cevaplar aynı.

## Etkinlik görünümü (20 Aralık 2026)

Süren etkinliğin teması odayı baştan sona giydirir: **arka plan**, mikrofondakilerin (ve Patron koltuğunun) **çerçevesi**, konuşurken **ses dalgası**, odadaki mesajların **balonu**. PK temasında etkinlik şeridinde altın PK arması durur.

| Tema | Ne için | Oda |
|---|---|---|
| Sade | Odan değişmez, yalnız etkinlik başlığı çıkar | her oda |
| İlk Selam | Tanışma geceleri | her oda |
| Pasta ve Mum | Doğum günü ve kutlama | her oda |
| Şiir Gecesi (yeni) | Şiir okuma geceleri | her oda |
| Sahne Işığı | Canlı müzik ve konser | Lv.2 |
| Yıldız Gecesi | Eğlence ve sohbet | Lv.2 |
| Şarkı Gecesi (yeni) | Şarkı söyleme geceleri | Lv.2 |
| Kupa Gecesi | Yarışma ve turnuva | Lv.3 |
| İki Kalp | Çiftlere özel geceler | Lv.3 |
| PK Arenası (yeni) | İki tarafın yarıştığı PK | Lv.3 |
| Ocak Başı | Aile buluşmaları | Lv.4 |
| Altın Gala | Büyük, özel geceler | Lv.5 |

- **Yazılmaz, yalnız çizilir.** Telefon, odanın süren etkinliğinin temasına bakar (`data/event-dress.ts`); kişinin kayıtlı çerçevesi, balonu, dalgası ve odanın kayıtlı arka planı değişmez. Bu yüzden etkinlik bitince, erken bitirilince, oda kapanınca, sunucu yeniden başlayınca, kişi mikrofondan inince ya da odadan çıkınca her şey kendiliğinden eski hâline döner.
- **Etkinlik sırasında değişiklik:** kişi çerçevesini, balonunu ya da dalgasını, oda sahibi arka planı değiştirirse seçim hemen kaydedilir, etkinlik bitince görünür.
- Kişi kartı ve profil kişinin kendi çerçevesini gösterir; mikrofonda olmayanın fotoğrafı değişmez. "Animasyonları azalt" ve "Efektleri kapat" burada da geçerlidir.
- **Eski uygulama:** etkinlikte yalnız eski arka planlar değişir; çerçeve, balon ve dalga herkesin kendisininki kalır. Yeni üç tema orada Sade gibi görünür, türler adı ve simgesiyle çıkar.
- **Açıklamalar ve önizleme:** başvuru formunda her temanın kartında arka plan, çerçeve, ne için olduğu ve gereken oda seviyesi yazar; karta dokununca tema örnek bir odada açılır, "Bu temayı seç" seçer (`event-preview.tsx`). Örnek oda gerçek odanın çerçeve, dalga ve balonunu çizer.
- **Rehber:** Etkinlik Merkezi'nin soru işareti ve Odamın Etkinlikleri › "Etkinlik nasıl yapılır?" (`event-guide.tsx`): başvurudan bitişe beş adım, etkinlikte neler olur, önce/sırasında/bitince, temalar. Sayılar canlı kurallardan gelir (`GET /api/events/meta` `rules`).
- Türler: Şiir, Şarkı, PK (`306_event_types_poem_song_pk.sql`); tür seçilince teması hazır gelir.
- Görseller: `app/assets/events/` (`tema/`: çerçeve, 26 kareli hareketli tabaka, 50 kareli dalga, balon). Test: `app/tests/event-dress.test.ts`, `server/api/test/event-types.test.mjs`.

**Panel:** "Odalar ve oyunlar › Etkinlikler" → **Etkinlikler › Etkinlik başvuruları**; "Odalar ve oyunlar › Etkinlik kuralları" → **Etkinlikler › Etkinlik kuralları**. Bekleyen başvuru sayısı menüde +1, +2 diye görünür.

## Etkinliği anında paylaş (29 Aralık 2026)

Sahibin isteği: "etkinlikler oda sahipleri ve süper yöneticiler tarafından kendi anlarında paylaşılabilsin."

- **Kim:** odanın sahibi ve odanın Süper Yöneticileri; etkinliği kimin girdiğine bakılmaz. Yankı seviyesi aranmaz (düz an için aranmaya devam eder). Yönetici ve üyeler görmez.
- **Nerede:** etkinliğin sayfası › Paylaş › Anında paylaş. İsteğe bağlı not (en çok 300 harf, süzgeçten geçer); fotoğraf eklenmez, kapak etkinliğindir.
- **Ne zaman:** etkinlik yaklaşırken ve sürerken. Kişi başına bir kez; anını silen yeniden paylaşabilir.
- **Kart etkinliği izler:** saat, "Devam Ediyor", "Tamamlandı", "İptal Edildi" kendiliğinden değişir. Etkinlik düzenlenip yeniden incelemeye giderse an onaya kadar kimseye görünmez; yönetim yayından kaldırırsa hiç görünmez.
- **Kim görmez:** paylaşanla ya da oda sahibiyle engelli olan; oda sahibinin hesabı silinmiş ya da askıdaysa herkes.
- **Yetki geri alınırsa** eski an kalır, yenisi paylaşılamaz. Şikâyet, beğeni, yorum ve silme düz andaki gibidir; şikâyette etkinliğin adı yazar.
- **Eski uygulama:** kart yerine yazı görür ("📅 “Ad” etkinliği: gün saat, “Oda” odasında"); paylaşma düğmesi yeni sürüm ister.
- Testler: `server/api/test/moment-event.test.mjs`, `app/tests/moment-event.test.ts`.

## Süper Yönetici etkinlik girer (26 Aralık 2026)

Sahibin isteği: odada Süper Yönetici yapılmış kişiler de o oda için etkinlik girebilsin.

- **Kim girer:** oda sahibi ve odanın Süper Yöneticileri (`room_admins.super`). Yönetici ve başka odanın Süper Yöneticisi giremez. Sahibin engellediği kişi ve hesabı askıda olan sahibin odası için de girilemez.
- **Koşullar sahibinkiyle aynı:** oda seviyesi, tema seviyesi, saat çakışması, bekleyen etkinlik sınırı ve yönetim onayı.
- **Etkinlik odanındır:** `events.owner_id` hep oda sahibi, `events.created_by` giren kişidir. Etkinlik sahibin adıyla yayınlanır. Zamanında başlatılmazsa ihlal, kim girmiş olursa olsun, sahibine yazılır; başvuru kısıtı da sahibe bakar, yani kısıtlı oda için Süper Yönetici de giremez.
- **Düzenleme ve iptal:** sahip hepsini, Süper Yönetici yalnız kendi girdiğini. Yetkisi geri alınan kişi artık düzenleyemez ve iptal edemez; etkinlik kalır, sahibi yönetir.
- **Kim girdi:** oda sahibi, oda yetkilileri ve panel görür ("Etkinliği giren", "Giren Süper Yönetici"); üyeler görmez.
- **Bildirimler (Similar Ekibi ve anlık bildirim):** Süper Yönetici incelemeye gönderince ya da iptal edince sahibine; onay, ret, yayından kaldırma ve odanın kapanması hem sahibine hem girene. Taslak kimseye bildirilmez.
- **Eski uygulama:** Süper Yönetici, sunucu canlıya çıkınca Etkinlik Merkezi › Odamın Etkinlikleri'nden başvurabilir. Oda içindeki "Etkinlik oluştur" düğmesi, "Etkinliği giren" satırı ve odaya göre kısıt uyarısı yeni sürüm ister.
- **Teknik:** `GET /api/events/meta` `rooms[]` artık `mine` ve `blockedUntil` taşır (önce kendi odam); etkinlik ayrıntısı ve yönetim listesi `enteredBy` `{name, publicNo}` taşır. Göç yok. Test: `server/api/test/event-super.test.mjs`, `app/tests/events.test.ts`.

## Sonraya kalanlar

- **Aşama 5:** yarışma sıralaması, gelişmiş istatistikler (gün/saat dağılımı, oda karşılaştırma, rapor dışa aktarma), bekleme listesi (`waiting` durumu hazır), takvimden tarih seçme.
- Hatırlatma saatleri (1 saat / 15 dk) sabit; yalnız açık/kapalı ayarlanır. Kişiye özel hatırlatma saati yok.
- Paylaşım bağlantısı giriş yapmamış kişide giriş ekranından sonra etkinliği açmaz (bildirim bağlantılarıyla aynı davranış).
- Etkinlik Alanı listesi (`GET /api/events`) hâlâ son 30 günün yanında bütün geçmiş onaylı etkinlikleri tarar: 200.000 geçmiş etkinlikte açılış başına ~100–130 ms. Etkinlik sayısı on binleri geçince bu liste için de bir dizin gerekir.

## Kurallar (varsayılan, Canlı ayarlar › Etkinlikler)

Başvuru Lv.1 oda ve üstü · en erken 30 dk sonrası için · en uzun 180 dk · en fazla 500 kişi · başlangıçtan 15 dk içinde başlatılmazsa biter ve ihlal yazılır · 30 günde 3 ihlalde 14 gün başvuru yapılamaz. Etkinlik başlangıçtan 10 dk önce başlatılabilir; zamanı geldiğinde odada biri varsa kendiliğinden başlar. Yer ayırtana 1 saat ve 15 dk önce, bir de başlarken hatırlatma gider (üçü de açık).

## Teknik

- Tablolar (`server/api/migrations/055_event_center.sql`): `event_categories`, `events` (başvuru durumu ve çalışma ayrı alanlarda), `event_reservations`, `event_participants`, `event_log`. Aşama 4 (`059_event_center_more.sql`): `event_reminders_sent`, `event_reminder_optout`, `event_reservations.remind`, `messages.event_id`. Açık etkinlikler dizini `events_open` (`222_events_open.sql`).
- Aşama 4 istekleri: `POST /api/events/remind`, `GET`/`POST /api/events/reminders`, `GET /api/events/report?days=&room=` (oda sahibi), `GET /api/admin/events/report?days=` (yönetim); `POST /api/messages` artık `event` alır.
- Sunucu: `server/api/events.mjs` (istekler, zamanlayıcı `EVENT_SWEEP_MS`), `server/api/event-rules.mjs` (temalar, durumlar, zaman pencereleri, plan kontrolü).
- Bağlantılar: oda kapatma (`rooms.mjs`), LiveKit giriş ve oda boşalması (`live.mjs`), `GET /api/room` içinde odanın etkinlik özeti, veri kopyası (`my-data.mjs`), kapak yüklemesi (`media.mjs` türü `eventcover`).
- Uygulama: `app/src/components/events/*`, `app/src/lib/events.ts`, `app/src/components/admin/events-admin.tsx`.
- Eski `room-events.mjs` kurulu eski sürümler için duruyor; yeni uygulama kullanmıyor. Eski kayıtların zamanı serbest yazı olduğu için yeni sisteme aktarılmadı.
- Kişisel veri: UK GDPR. Etkinliği oluşturan, rezervasyonlar (hatırlatma tercihiyle), katılımlar, gönderilen hatırlatmalar, "tüm hatırlatmalar kapalı" tercihi ve mesajın taşıdığı etkinlik veri kopyasında; hesap silinince hatırlatma kayıtları ve tercih silinir. İşlem kaydı (`event_log`) yönetim kaydıdır.
- Testler: `server/api/test/events.test.mjs` (Odamın Etkinlikleri, yönetim kayıtları dahil), `event-guards.test.mjs` (düzenlemede kalan tema, başlatmayla aynı anda iptal/düzenleme/inceleme/kaldırma, kaldırma ile düzenleme arasında kilitlenme yok, kısıt tarihinin Türkiye saati), `event-sweep-guard.test.mjs` (zamanlayıcının "zamanında başlatılmadı" bitişi sahibin iptali ya da düzenlemesiyle aynı anda), `event-reminders.test.mjs` (zamanlama, ikinci bir sunucu aynı veritabanını tararken ve yeniden başlarken çift gönderim yok, kişi/etkinlik/platform kapatmaları, paylaşım mesajı, kaldırılan etkinlik), `event-report.test.mjs` (sayılar, yalnız kendi odaları, dönem); uygulama: `app/tests/events.test.ts`, `dm-thread.test.ts`, `live-settings-format.test.ts`.
