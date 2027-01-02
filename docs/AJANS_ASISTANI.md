# Ajans asistanı

Güncelleme 4, madde 17. Ajans sahibi, ajansına yeni yayıncı getirmesine yardım eden bir **asistan** atar. Asistanın
getirdiği yayıncılar kazandıkça, ajansın o yayıncılardan aldığı komisyonun sahibin belirlediği yüzdesi asistanın
hesabına **elmas** olarak geçer. Pay ajansın komisyonundan çıkar; yayıncının kazancından da platformdan da ek bir şey
çıkmaz.

Kod: `server/api/agency-assistants.mjs` (uç noktalar ve kurallar), `server/api/agency-assistants-admin.mjs` (yönetimin
listesi, müdahaleleri ve süre işi), `server/api/agency-lib.mjs` (komisyon motorunda
bölüşüm: `assistantAt`, `bookAssistantShare`, `reverseAssistantShares`), `migrations/058_agency_assistants.sql`,
`test/agency-assistant.test.mjs`. Uygulama: `app/src/components/agency-assistants.tsx` (Ajans paneli › **Asistanlar**
sekmesi, asistanın kendi kartı), `app/src/lib/agency-assistant.ts` (örnek hesap), Gelir › Gelir kaynakları
"Ajans asistanı payı".

## Para akışı

Matrah, **ajansın kendi komisyonudur**: komisyon kaydında yayıncının ajansına yazılan `direct` satırı (geçiş komisyonu
varsa ondan sonra kalan). Üst ajansın fark payına dokunulmaz.

```
asistan payı = ajansın komisyonu × pay %          (1/10.000 elmas, sıfıra doğru; küsurat sahipte kalır)
sahibe kalan = ajansın komisyonu − asistan payı
```

Komisyonu yazan işlemin içinde (`calcEvent`), aynı anda:

| Kayıt | Tutar |
|---|---|
| `agency_ledger` `direct` (sahip) | + ajansın komisyonu (değişmedi) |
| `agency_ledger` `assistant` (sahip) | − asistan payı |
| `agency_assistant_ledger` (asistan) | + asistan payı (kesin), `wallet`: cüzdana geçen tam elmas |
| `users.diamonds` ve `ledger` "Ajans asistanı payı" (kanal `asistan`) | + tam elmas |
| `diamond_locks` (kanal `asistan`) | aynı elmas, mağaza jetonu kilidi kadar (`LOCK_DAYS_STORE`, 7 gün) |

**Örnek:** yayıncı 100 elmas kazanır, ajansın oranı %20 → ajansın komisyonu 20 elmas. Pay %80 → asistana 16, sahibe
4 elmas. `agency_commissions.agency_amount` 20 kalır, `assistant_amount` 16 yazılır; ödemede sahibin hesabı 4 elmas
olarak sayılır.

**Küsurat:** cüzdana yalnız tam elmas geçer. Asistanın kesin toplamı birikir; her bölüşümde cüzdana
`⌊kesin toplam⌋ − daha önce geçen` kadar elmas geçer. 7 elmaslık gelirde pay 1,12 elmastır: 1 elmas geçer, 0,12
bekler ve sonraki paylarla tamamlanır. Cüzdana geçen hiçbir zaman kesin toplamı aşmaz.

**İade ve ters kayıt:** iade, hediyenin zamanına tarihli negatif bir gelirdir (`jeton.mjs`); aynı kurallarla, aynı payla
hesaplanır: sahibin `assistant` satırı artı, asistanın satırı eksi, cüzdandan elmas geri alınır. Asistanın bakiyesi
yetmezse alınabildiği kadar alınır; kalan borç olarak kalır ve sonraki paylar önce onu kapatır. Merkezin
`commissions/reverse` ters kaydı da asistan payını aynı yoldan geri alır. Her bölüşüm bir kez yazılır
(`agency_assistant_ledger.commission_id` tekil, ters kayıt `reverses` tekil); satırlar değiştirilemez ve silinemez.

## Kurallar

- **Ajans asistana devredilirse (28 Aralık 2026):** panelde "Sahibini değiştir" ile ajansın sahibi olan asistanın asistanlığı
  kendiliğinden biter; Ben sayfasında Asistan merkezi yerine Ajans Merkezi çıkar. Başka bir ajansın asistanı devralamaz.
- **Kim atar:** yalnız ajans sahibi atar ve payı değiştirir. Çıkarmak asistanın onayıyla olur (merkez `agencies.manage` ile anında çıkarabilir).
- **Asistanlık teklifi (sahiplerin kararı, 26 Kasım 2026):** sahip asistanı payla birlikte ekleyince bu bir tekliftir; asistan SimilarClub Sistem sohbetinde **Onayla** derse başlar, **Reddet** derse kapanır. Onaylanana kadar pay yazılmaz, kodu çalışmaz; sahip teklifi geri alabilir. Reddedilen ya da geri alınan teklif kapanır (`end_reason` `declined` / `withdrawn`, migration 217): ajansın asistan yeri boşalır. Teklifi **reddeden** kişiye aynı ajans o hafta yeniden teklif gönderemez, pazartesiden (00:00, Türkiye) itibaren gönderebilir; sahibin çıkardığı asistandaki bekleme gibi. **Geri alınan** teklif beklemez (yanlış pay hemen düzeltilsin diye), ama bir ajans aynı kişiye bir takvim haftasında en fazla **3 teklif** gönderebilir (geri alınanlar dahil; her teklif kişiye bildirim gider, teklif-geri al döngüsüyle bildirim yağdırılmasın diye). Sınırı aşan ekleme 409 alır, mesaj ne zaman yeniden denenebileceğini söyler; satır yazılmaz, bildirim gitmez. Bu bekleme ve 3 sınırı Aralık 2026 denetiminin önerisidir, sahiplerin onayını bekliyor (`agency-assistants.mjs` `OFFERS_PER_WEEK`). Aralık 2026'ya kadar bu iki cevap veritabanının izin verdiği değerler arasında yoktu: ret ve geri alma "Sunucu hatası" verir, teklif açık kalır, ajansın yerini ve kişinin başka tekliflerini tutardı. Aynı ret iki kez gelirse (çift dokunuş) ilk ret döner. Pay sonradan sahip tarafından değiştirilemez (yalnız yönetim düzeltir, `POST /api/agency/assistants/share`). Uç: `POST /api/agency/assistants/offer/answer` `{ assistantId, answer: accept|reject }`.
- **Çıkarma onayı (sahiplerin kararı, 25 Kasım 2026):** sahip “Asistanlıktan çıkar” deyince asistana istek gider (bildirim ve SimilarClub Sistem mesajı). Asistan **Onayla** derse asistanlık biter, **Reddet** derse sürer, **İtiraz et** derse konu yönetime geçer. Asistan reddederse sahip yönetime itiraz edebilir. Yönetim iki tarafla iletişime geçip panelde “kalsın” ya da “çıkarılsın” der; iki tarafa bildirim gider. Bir asistan için aynı anda tek açık istek olur; retten sonra yeni istek değil itiraz açılır. Her adım `agency_audit`e yazılır (`assistant.remove_*`).
- **Cevapsız kalan kendiliğinden sonuçlanır (sahiplerin kararı, 2 Ocak 2027):** asistan çıkarma isteğine
  `assistant_policy.answer_days` (7) gün içinde cevap vermezse asistanlık biter; cevaplanmayan teklif de aynı sürede
  kapanır. İkisinde de `end_reason` `timeout`tur, kazanılan elmas kişide kalır. Bir gün önce iki tarafa hatırlatılır ve
  ikisi de bu hatırlatmadan en az bir gün sonra kapanır: kuraldan önce bekleyen ya da süre kısaltılınca geçmiş kalan da
  önce hatırlatılır. Reddedilen ve itiraz edilen istekte süre işlemez. Süresi dolan asistan aynı hafta yeniden eklenemez,
  süresi dolan teklif yeniden gönderilebilir. İş: `agency-assistants-admin.mjs` `assistantJobs` (ajans işleriyle her tur),
  göç 360. Eski uygulama isteği `closed`, notu “Süre doldu: asistan cevap vermedi” olarak görür.
- **Yönetim her asistanlığa müdahale eder (sahiplerin kararı, 2 Ocak 2027):** panel › Ajans ve yayıncı › Ajanslar ›
  **Asistanlar** (ve ajansın kendi penceresi). Liste: asistan, ajans, pay, başlangıç, son giriş, kazandığı elmas, durum.
  Gerekçeyle (3–300) çıkarır (bekleyen istek de kapanır), teklifi iptal eder, payı değiştirir (haftalık kural aynı), itirazı
  karara bağlar, **asistan ekler**. Ekleme de bir tekliftir: kişi onaylayınca başlar; kurallar uygulamadaki eklemeyle aynı
  tek listededir (`offerRefusal`) ve panel göndermeden önce nedeni gösterir. Hepsi aynı yollardan geçer (`offerTo`,
  `centreEnd` → `endAssistant`, `changeShare`), `agency_audit`e panel kullanıcısının adıyla yazılır, iki tarafa
  SimilarClub Sistem'den haber gider. Kişiler uygulama ID'siyle anılır.
- **Yasaklı hesap asistan yapılamaz (2 Ocak 2027):** uygulamadan da panelden de; ekip test hesabı ile gerçek ajans karışmaz.
- **Tek yer: SimilarClub Sistem sohbeti (sahiplerin kararı, 24 Aralık 2026):** teklif, cevap, pay değişikliği ve çıkarma
  adımları telefon bildiriminin yanında mesaj olarak da gider. Teklif ve çıkarma isteği orada cevaplanır (Onayla, Reddet,
  İtiraz et); cevaplanan mesajda ne dendiği yazar, geri alınan teklifin mesajı kalkar. Ben sayfasında kart yoktur; ajans
  ve asistan ekranında yalnız mesajı açan düğme durur. Bu iki soru, bildirim türü kapatılsa da gider (`agency-asks.mjs`,
  migration 327 o gün bekleyenleri de aktarır). Eski sürümlerde sohbette düğme yoktur: mesaj Ben'deki eski karta götürür.
- **Kim asistan olur:** ajansın şu anki yayıncılarından ya da ekibinden biri; sahibin kendisi olamaz; kişi aynı anda
  tek ajansta asistan olabilir.
- **Ajans dışından asistan (sahiplerin kararı, 15 Aralık 2026):** erkekler yayıncı olamaz ama ajans asistanı olup
  yayıncı getirebilir ve komisyondan pay kazanabilir. Sahip, Asistanlar › Ekle'de kişiyi **8 haneli ID'siyle** bulur
  (ad araması yalnız ajansın kendi insanlarını gösterir) ve teklif gönderir; kişinin önce ajansın yayıncısı ya da
  ekibinden olması gerekmez. Sonuç satırında **Yayıncı / Ekipte / Ajans dışında** yazar; teklif gönderilemiyorsa nedeni
  de. Teklif, onay, ret, haftalık sınırlar ve çıkarma onayı aynıdır. Kişi onaylayınca ajansa yalnız **Asistan** olarak
  bağlanır: ajansın yönetim yetkilerini almaz (ekip rolü yok), kendisi yayıncı olmadığı için kendinden komisyon doğmaz;
  payı yalnız getirdiği yayıncılardan gelir. Kayıtta `agency_assistants.outside` (migration 264) işaretlidir; "ajanstan
  ayrıldı" kuralı bu kayda uygulanmaz.
  - Ajans dışından olamaz: **başka bir ajansın sahibi**, **başka bir ajansın yayıncısı** (yayıncı kendi ajansına
    bağlıdır) ve **başka bir ajansın ekibinden** biri. Teklif sırasında ve onay anında yeniden bakılır (arada ajans
    kurduysa onaylayamaz).
  - **Ajans değişince biter (28 Aralık 2026):** yayıncı başka ajansa geçince (kendi katılır ya da merkez taşır) eski ajanstaki
    asistanlığı ve bekleyen teklifi kapanır, asistan çerçeveleri çantadan alınır; yeni ajans ona teklif gönderebilir. Eski
    ajansın ekibinde görevi sürüyorsa asistanlık kalır. Ajans kapanınca oradaki asistanlıkların hepsi kapanır.
  - Asistanlık sürerken başka bir ajansın ekibine alınamaz ve ajans kuramaz (önce asistanlığın bitmesi gerekir).
    Başka bir ajansa **yayıncı olarak katılırsa** (kadın hesap) asistanlığı o anda biter (`end_reason` `left`); ajansa
    bildirim gider.
  - Asistanlık bitince (çıkarma onayı, merkez, hesap silme) bağ da biter.
  - **Para çekme:** onaylanmış ve süren asistanlık (onaylı bir ajansta) para çekme ve Jeton Noktası'na bozdurma hakkı
    verir; erkek hesaplar dahil (`streamer-rule.mjs`, `YAYINCI_KURALLARI.md`). Yüz doğrulaması şartı açıksa o da
    gerekir. Asistanlık bitince hak da biter; o güne kadar açılmış talep ötekiler gibi karara bağlanır.
- **Sınır:** aynı anda en fazla `assistant_policy.max` asistan (varsayılan 1, en çok 10). Merkez, finans panelinde
  Ajanslar › Asistanlar'dan (ya da Ajans merkezi › Ağ kuralları) cevap süresiyle birlikte değiştirir; önce 1, sonra 3, sonra 5 gibi kademeli açılabilir. Sınır düşürülürse
  görevdeki asistanlar kalır, yalnız yenisi eklenemez.
- **Getirdiği yayıncı:** `agency_streamers.invited_by`. Asistanın uygulamadan gönderdiği ve kabul edilen davet
  (`agency_requests.created_by`) ya da asistanın kendi davet koduyla katılım. Asistan kodu ajans kodu gibi
  "Davet koduyla katıl"a yazılır; yayıncı ajansın kendisine katılır. Eski davetler, migration'da kabul edilen davetten
  dolduruldu; ajans koduyla katılımlarda davet eden kaydı yoktu, kod yoluyla kayıt bu sürümden itibaren tutulur.
- **Pay:** %0–100, tam sayı. İlk pay atamayla başlar. Değişiklik **her takvim haftasında bir kez** yapılır ve
  **sonraki pazartesi 00:00'da (Türkiye saati)** başlar; o zamana kadar eski pay sürer. Geçmiş kazançlar değişmez:
  her gelir, gerçekleştiği andaki payla hesaplanır.
- **Çıkarma, ayrılma, silme:** asistanlıktan çıkarılınca, kişi ajanstan ayrılınca (yayıncılığı ve ekip görevi bitince)
  ya da hesabını silince o andan sonra pay yazılmaz. Getirdiği yayıncılar ajansta kalır, komisyonun tamamı sahibe
  yazılır. Sahip, çıkardığı kişiyi aynı hafta yeniden ekleyemez (payın haftalık kuralı böyle aşılmasın diye).

## Destekçi payı neden yok

Ekran örneklerinde destekçilerin jeton yüklemesinden de bir pay vardı. Bizde ajans komisyonu yalnız **yayıncının
geliri** üzerinden yazılır (`income_events`); jeton yüklemeleri (`purchases`) hiçbir ajansa gelir yazmaz. Asistanın
payı ajansın komisyonundan çıktığı için, destekçi tarafında bölüşülecek bir ajans geliri yoktur. Yeni bir gelir icat
edilmedi; destekçi payı yalnız kurallar sayfasında açıklandı.

## API

| Uç nokta | İş |
|---|---|
| `GET /api/agency/assistants?id=` | Sahip (ve merkez): sınır, asistanlar, payları, sayılar |
| `GET /api/agency/assistants/candidates?id=&q=` | Asistan yapılabilecek kişiler (ajansın yayıncıları ve ekibi); her birinde `no`, `relation`, `why: null` |
| `GET /api/agency/assistants/candidates?id=&no=` | 15 Aralık 2026: ID ile tek hesap, ajans dışından da: `{ users: [{ id, name, avatarUrl, no, role, relation: streamer\|staff\|outside, why }] }`; `why` teklif gönderilemiyorsa nedeni (yoksa `null`). Yalnız yeni uygulama `no` gönderir |
| `POST /api/agency/assistants/add` `{ id, user, pct }` | Asistanlık teklifi gönder; kişi onaylayınca ilk pay başlar. 409: yer dolu, bu hafta çıkarılan ya da teklifi reddeden kişi, aynı kişiye bu hafta 3 teklif |
| `POST /api/agency/assistants/share` `{ id, assistantId, pct }` | Payı değiştir (haftada bir, pazartesiden geçerli) |
| `POST /api/agency/assistants/remove` `{ id, assistantId, ask }` | Sahip: asistana çıkarma isteği gönderir (`{ removed: false, request }`). Merkez: anında bitirir. `ask` göndermeyen eski uygulamaya 409 “İsteğin gönderildi… güncelle” döner, istek yine açılır |
| `POST /api/agency/assistants/removal/answer` `{ requestId, answer: accept|reject|dispute, note? }` | Asistan: onayla (biter), reddet (sürer), itiraz et (açıklama 3–500; yönetime geçer) |
| `POST /api/agency/assistants/removal/dispute` `{ requestId, note }` | Sahip: reddedilen isteğe itiraz (yönetime geçer) |
| `GET /api/admin/agency/assistant-removals[?status=all]`, `POST /api/admin/agency/assistant-removals/resolve` `{ requestId, outcome: remove|keep, note }` | Yönetim (panel › Ajanslar › Asistanlar; 2 Ocak 2027'ye kadar Asistan itirazları): itirazları görür, iki tarafla görüşüp karar verir |
| `GET /api/admin/agency/assistants[?agencyId=]` | Yönetim: `{ max, answerDays, assistants }`; sürenlerin hepsi, bitenlerin son 500'ü. Satırda `state`: `active`, `offer`, `asked`, `disputed`, `ended`; `settlesAt` kendiliğinden sonuçlanacağı an |
| `GET /api/admin/agency/assistants/detail?id=` | Yönetim: tek asistan ve geçmişi (`history`: kim, ne yaptı, gerekçe) |
| `GET /api/admin/agency/assistants/check?ownerNo=\|agencyId=&no=` | Yönetim: eklemeden önce `{ agency, person, why }` |
| `POST /api/admin/agency/assistants/add` `{ agencyId, no, pct, reason }` | Yönetim: teklif gönderir |
| `POST /api/admin/agency/assistants/remove` `{ assistantId, reason }` | Yönetim: çıkarır ya da teklifi iptal eder (`offer: true`) |
| `POST /api/admin/agency/assistants/share` `{ assistantId, pct, reason }` | Yönetim: payı değiştirir (pazartesiden) |
| `GET /api/agency/me` → `assistant` | Asistanın kendi kartı: pay, kod, getirdikleri, kazancı, son paylar |
| (asistan kaydı) `member`, `relation`, `outside` | `member`: sayılır mı (ajansın insanı ya da ajans dışından asistan; eski uygulama `false`u "Ayrıldı" gösterir). `relation`: `streamer` / `staff` / `outside` (15 Aralık 2026). `outside`: ID ile ajans dışından atandı |
| `GET /api/agency/lookup?code=` | Asistan kodunda `assistant.name` döner |
| `GET /api/wallet/income` | Asistan olan ya da olmuş kişide "Ajans asistanı payı" satırı |

## Bilinen sınırlamalar

- Asistan elması, hediyenin jetonu nereden gelirse gelsin mağaza jetonu kilidi kadar kilitlenir.
- İade asistanın elmasını geri alırken kilit satırlarına dokunmaz; kalan kilit en çok kilit süresi boyunca başka
  elmasları da kilitli gösterebilir (para çıkmaz, yalnız erken çıkamaz).
- Ajans hesabındaki elmas (1.000 elmas = 1 USD, ajans ödemesiyle) ile cüzdan elması aynı sayıyla taşınır; cüzdan
  elmasının çekim değeri cüzdan kurallarındadır.
- Eski uygulamalar ID ile aramayı bilmez: ajans dışından asistanı yalnız yeni uygulama ekler. Eski uygulama böyle
  bir asistanı listesinde ve kendi kartında normal "Asistan" olarak görür (`member: true`).
- Ajans dışından asistanın para çekme hakkı bütün elmaslarını kapsar (yalnız asistan payını değil), ajans sahibininki
  gibi. Bir ajansın kendisini sırf çekim için asistan yaptırması riski: yönetim ajans başına asistan sınırını tutar.
- Ajanstan ayrılan asistanın kaydı, sahip yeni asistan ekleyene ya da çıkarana kadar "Ajanstan ayrıldı" olarak görünür;
  pay ayrıldığı andan itibaren zaten yazılmaz.
