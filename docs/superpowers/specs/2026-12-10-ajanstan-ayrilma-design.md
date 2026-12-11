# Ajanstan ayrılma (ücretli / ücretsiz) ve transferin kapanması

**İstek (sahipler, 10 Aralık 2026):** yayıncı transferi şimdilik kapansın, kurgu için erken. Yerine "Ajanstan ayrıl"
gelsin: ajans sahibi ücretsiz bırakır ya da elmas olarak bir ücret yazar; ücret yayıncının elmasından düşer.

**Neden:** ajans yayıncıyı bulmak için reklam verir, onu eğitir; bu yatırımın değerini ancak yatıran bilir, o yüzden
ücreti ajans sahibi belirler ve sınır yoktur. Ücretli ayrılmada ya uygulamaya bir yükleme girer (yayıncıya hediye
atılır) ya da yayıncı çalışmadan hiçbir şeyin olmayacağını anlar. Aradaki anlaşmazlıkları yönetim ekibi üstlenir.

## Hedefler

- Yayıncı ajanstan ancak ajans sahibinin seçtiği koşulla (ücretsiz ya da yazdığı ücret ödenerek) ayrılır.
- Ajans sahibi cevap vermezse yayıncı sonsuza kadar beklemez: 7 gün sonra ücretsiz ayrılır.
- Yönetim her talebi panelde görür ve her an müdahale edebilir.
- Transfer kodu silinmez, kapanır: ileride transfer ekranına ihtiyaç olabilir (sahipler).

## Hedef dışı

- Transferin yeni kurgusu (sonra konuşulacak).
- Ücret üst sınırı (bilerek yok).
- Ajans sahibinin talebi "reddetmesi" (seçenek yok; yüksek ücret fiilen "bırakmıyorum" demektir).

## Kaçınılacaklar (çalışsa da başarısızlık sayılır)

- Yayıncının talebi açıp kapatarak ajans sahibini bildirimle bunaltması.
- Ücretin kilitli elmastan ya da eksi bakiyeyle alınması.
- Ödenen ücretin kaybolması ya da iki kez alınması (tek seferlik, aynı işlemde).
- Yönetim yayıncısının yönetim dışında bir yoldan ajansa girmesi.

## Akış

1. **Talep.** Ajanstaki yayıncı "Ajanstan ayrıl" der, isterse bir not yazar (3–300). **48 saatte en fazla 1 talep**:
   süre son talebin açıldığı andan sayılır; talep geri çekilse, sonuçlansa ya da yönetim kapatsa da değişmez.
   Açık bir talep varken ikincisi açılamaz.
2. **Bildirim.** Ajans sahibine (ve ajansta `leaves.manage` yetkisi olanlara, bkz. Yetkiler) bildirim gider:
   "X ajanstan ayrılmak istiyor".
3. **Ajans sahibinin kararı:**
   - **Ücretsiz:** yayıncı o anda ayrılır.
   - **Ücretli:** sahibi tutarı tam elmas olarak yazar (en az 1, üst sınır yok). Yazdıktan sonra değiştiremez.
     Yayıncıya bildirim gider: "Ayrılma ücreti: N elmas".
4. **Ödeme (ücretli).** Yayıncı ekranında ücreti ve kullanılabilir elmasını görür; "Öde ve ayrıl" der.
   - Ücret yalnız **kullanılabilir** elmastan düşer (bugünkü `spendDiamonds`: kilitli elmas ve ceza borcu kuralları
     aynen). Yetmezse "Bakiye yetersiz: N elmas daha gerekli" görür ve yayıncı ajansta kalır.
   - Ödenince elmas yayıncıdan düşer, aynı işlemde eski ajansın defterine gelir yazılır ve yayıncı ayrılır.
   - Ödenene kadar yayıncı eski ajansındadır; kazancından ajans komisyon almaya devam eder.
   - Ödeme için süre sınırı yok. Yayıncı talebini her an geri çekebilir (ücret yazılmış olsa da).
5. **7 gün cevap yok.** Talep açıldıktan 7 gün sonra ajans sahibi hâlâ seçmemişse ayrılış **ücretsiz** onaylanır
   (zamanlanmış iş) ve yönetime panelde "Süre doldu, ücretsiz ayrıldı" diye düşer.
6. **Ayrıldıktan sonra.** Ücretsiz de ücretli de: yayıncının **3 günü** (`streamer_policy.pick_days`) vardır; bu sürede
   davet kodu ya da bağlantıyla bir ajansa doğrudan katılabilir. Katılmazsa **yönetim yayıncısı** olur (kazancı, çekimi,
   haftalık bonusu sürer). Bugün ayrılan hemen yönetim yayıncısı oluyordu; bu değişir.
7. **Yönetim yayıncısı** bir ajansa yalnız **yönetim taşır** (panelde bugünkü "ata" işlemi, `POST
   /api/admin/agency/assign`). Kendisi katılamaz, istek de gönderemez.

## Ücretin gittiği yer

Eski ajansın komisyon defterine gelir: `agency_ledger` yeni tür `leave_fee`, artı tutar, talebin dönemi. Ajansın normal
ödemesiyle (ödeme talebi ya da Jeton Noktası'na aktarım) çekilir. Ajans sahibinin kişisel cüzdanına gitmez.
Yayıncı tarafında cüzdan hareketi: "Ajanstan ayrılma ücreti", ref `leave:<id>` (tek seferlik).

## Yönetim (panel)

Yeni sayfa ya da sekme: **Ajans ve yayıncı › Ajanslar › Ayrılma talepleri.**

- Liste: ne zaman, yayıncı (ad + 12 haneli ID), ajans, durum, ücret, not. Durum süzgeci; "Yönetim kararı" süzgeci
  süresi dolup ücretsiz ayrılanları ve ödeme bekleyenleri öne alır.
- Müdahaleler (gerekçe zorunlu, denetime yazılır):
  - **Ücreti düşür** (ödeme bekleyende; yeni tutar eskisinden küçük, en az 1).
  - **Ücretsiz ayır** (bekleyen ya da ödeme bekleyen talepte; yayıncı hemen ayrılır).
  - **Kapat** (talebi iptal eder, yayıncı ajansta kalır).
- Yayıncıyı bir ajansa taşıma bugünkü "ata" işlemiyle (yönetim yayıncısı dahil).

## Transferin kapanması

- Yeni ayar `transfer_policy.enabled` (varsayılan **false**). Kapalıyken `POST /api/agency/transfer` 409 "Transfer
  şimdilik kapalı" der; uygulamada transfer düğmeleri ve formları gizlenir (ajans ofisindeki Transferler listesi eski
  kayıtlar için salt okunur kalır).
- Bugün bekleyen transfer yok (10 Ara'da kontrol edildi). Ayar kapanırken bekleyen olursa: iptal, not "Transfer kapandı".
- Eski "Ajanstan ayrıl" (transfer içindeki `streamer_leave`) ve `streamer_policy.can_leave` artık kullanılmaz; yeni
  sistem bağımsızdır. Alt ajans bağımsızlığı, üst ajans değiştirme ve alt ajans kapatma (aynı transfer tablosu) bu
  işten etkilenmez.

## Ayarlar (panelde Ajans ayarları, form olarak)

`leave_policy`: `enabled` (varsayılan kapalı; yeni uygulama yayına çıkınca panelden açılır), `cooldown_hours` (48), `decision_days` (7). Panelde form; değişiklik gerekçeli ve
denetimli (bugünkü ajans ayarları gibi).

## Veri

Yeni tablo `agency_leaves`:
`id, streamer_id, agency_id, note, status, fee, fee_set_by, fee_set_at, paid_at, decided_by, decided_at, decision_note,
created_at, ref (unique)`.
Durumlar: `pending` (ajans kararı bekliyor) → `awaiting_payment` (ücret yazıldı) → `completed`; ya da `withdrawn`
(yayıncı geri çekti), `cancelled` (yönetim kapattı / yayıncı başka yoldan ajanstan çıktı / ajans kapandı).
`completed` alt nedeni: `free`, `paid`, `timeout`, `admin_free`.
Bir yayıncının en fazla bir açık (`pending` | `awaiting_payment`) talebi olur (kısmi benzersiz dizin).
Kurallar: `my-data-tables.mjs` (EXPORTED: yayıncının kendi talepleri) ve `reset-data.mjs` (WIPE_EXTRA) listelerine girer.

## API (uygulama)

- `POST /api/agency/leave { note?, ref }` → talep (48 saat kuralı, açık talep kuralı, ajansta olma şartı).
- `GET /api/agency/leave` → yayıncının açık/son talebi, kullanılabilir elmas, bir sonraki talep zamanı.
- `POST /api/agency/leave/withdraw { id }`.
- `POST /api/agency/leave/pay { id, ref }` → ödeme ve ayrılış (tek işlem).
- Ajans tarafı: `GET /api/agency/leaves?id=` (ajansın talepleri), `POST /api/agency/leaves/decide { id, leaveId, mode:
  'free'|'paid', fee? }`.

## API (yönetim)

`GET /api/admin/agency/leaves`, `POST /api/admin/agency/leaves/act { leaveId, action: 'lower'|'free'|'close', fee?,
reason }`. Panelin `app-admin.ts` listesine ve uygulamanın `panel.mjs` PANEL_ROUTES'una eklenir. Görme ve
müdahale ayrı yetkilerle (sahipler, 10 Ara): `app.agency_leaves` (görme) ve `app.agency_leaves_manage` (ücreti düşürme, ücretsiz ayırma, kapatma; kritik); rol düzeninde "Ajans ve yayıncı › Ajanslar" altında.

## Yetkiler (ajans içi)

Kararı ajans sahibi ve ajansta yeni `leaves.manage` yetkisi verilmiş personel verir (bugünkü `transfers.manage`
gibi). Ajans sahibinde her zaman vardır.

## Uç durumlar

- Talep açıkken yayıncı başka yoldan ajanstan çıkarsa (yönetim taşıdı, ajans kapandı, hesap silindi, pasiflikten
  düştü): talep `cancelled`, not nedenini söyler.
- Ödeme anında yayıncı artık o ajansta değilse ödeme reddedilir, talep kapanır.
- Ödeme ile yönetimin "ücretsiz ayır"ı aynı anda: satır kilidiyle (FOR UPDATE) yalnız biri geçer.
- Ücret yazıldıktan sonra yayıncının elması ceza borcuna giderse: `spendDiamonds`'ın bugünkü ceza borcu mesajı görünür.
- Erkek ya da doğrulanmamış hesap zaten ajansta olamaz; kural değişmez.

## Bildirimler

Ajansa: yeni talep, 7 günün dolmasına 24 saat kala hatırlatma, ödeme yapıldı. Yayıncıya: ücretsiz bırakıldı / ücret
yazıldı / süre doldu ücretsiz ayrıldın / yönetim kararı / 3 gün içinde bir ajansa katıl hatırlatması (ayrılınca).

## Yayına çıkış

Sunucu ve panel birlikte; uygulama ekranları sonraki Google Play sürümüyle. Eski uygulamada: transfer formu açılır ama
sunucu "Transfer şimdilik kapalı" der; eski "ayrıl" düğmesi aynı mesajı alır (yeni ekran güncellemeyle gelir).

## Yaklaşımlar

1. **Mevcut transfer altyapısının üstüne** (yeni tür + alanlar): az kod, ortak süre işi ve liste. Seçilmedi: transfer
   ileride ayrı bir ekran olarak geri gelebilir, ikisi birbirine karışmasın (sahipler).
2. **Sıfırdan ayrı "ayrılma talepleri" sistemi** (seçilen): kendi tablosu, uçları, süre işi, panel sekmesi; transfer
   kodu kapalı ama dokunulmadan durur.

## Kurulum kararları

- **Dönem:** ücret, **ödendiği andaki** komisyon dönemine yazılır (bugünkü transfer ücreti gibi); kapanmış bir döneme
  yazılmaz. ("Talebin dönemi" yerine.)
- **Her ajans kendi yayıncısından sorumlu (sahipler, 10 Ara):** "üst ajans / alt ajans" bağı yalnız uygulamanın
  referans ödülüdür, başka etkisi yoktur. Kararı yalnız yayıncının **kendi ajansı** verir (sahibi ya da
  `leaves.manage` personeli); referans ajans talebi görmez, karar veremez, ücretten pay almaz. Ücretin **tamamı** kendi
  ajansına gider; asistan payı, seviye, "son 30 gün" ve performans hesaplarına girmez (yayın kazancı değil).
- **3 gün (sahipler onayladı):** yeni ayrılma ile çıkan için süre **ayrıldığı andan** başlar (pasiflikten düşenin kuralı gibi). Bu sürede
  yeni kayıt olan biri gibi kodla, bağlantıyla ya da ajansın davetini kabul ederek katılabilir; ayrıldığı ajansa da
  dönebilir.
- **Ajans sahibi ayrılamaz (sahipler onayladı)** (kendi ajansında yayın yapsa da): önce ajansını kapatır. **Personel olan yayıncı** ayrılmak
  isterse kararı ajans sahibi verir; talebi açan kendi talebine karar veremez.
- **Mevcut yönetim yayıncıları:** toplu duyuru yok. Eski uygulamada transfer denerse sunucu şunu der: "Transfer şimdilik
  kapalı. Bir ajansa geçmek için Destek'e yaz; yönetim seni taşır."

## Kuruluma bırakılanlar

Ekran yerleşimi (ajans ofisi ve yayıncının ajans ekranı mevcut dile uyar), bildirim metinlerinin son hâli, testlerin
dağılımı.
