# Kimlik numarası (kişinin ve odanın ID'si)

Her hesabın kendi **ID'si** var: 8 haneli, sunucunun verdiği, hiç değişmeyen ve başka kimsede olmayan bir numara.
Profilde "ID:…" olarak görünür. **Odanın ID'si, sahibinin ID'sidir.** Oda her açıldığında yeniden kurulsa da ID'si
aynı kalır. Kişiyi ya da odasını bulmak için artık sunucunun hesap kimliği (uuid, "Sunucu hesabı") gerekmez.

## Neden

Önceden ID'yi telefon, hesap kimliğinden hesaplıyordu:

- Numara eşsiz değildi. Yaklaşık bir milyon farklı değer vardı, ilk çakışma birkaç bin hesapta çıkar.
- Sunucu bu numarayla kimseyi bulamıyordu.
- Odanın 8 haneli ID'si her açılışta değişiyordu.

Yetkililer de bu yüzden kişiyi uzun hesap kimliğiyle arıyordu.

## Nasıl çalışır

- `server/api/migrations/082_public_numbers.sql`: `users.public_no`, eşsiz ve değişmez.
- `server/api/migrations/238_short_public_numbers.sql` (10 Aralık 2026, sahipler: "8 hane", "Ortası olsun"):
  - Numaralar **8 haneli** ve **sırayla** verilir, **10100000**'den başlar. İlk üyeler küçük numara alır ama numara
    kaç hesap olduğunu hemen söylemez.
  - **10000000–10099999 ayrılmış:** kuruculara ve mağazanın özel ID'lerine. Sayaç buraya girmez; bu aralıktan numara
    şimdilik elle (veritabanında) verilir.
  - O gün canlıdaki birkaç hesap kayıt sırasına göre yeniden numaralandı. Eski 12 haneli numaralar saklanmadı
    (sahipler: "önemli değil").
- **Biçim:** 8 hane, 10 ile başlar. İletişim filtresi kullanıcı ID'sini bu biçimden tanır (`contact-filter.mjs`
  `userId`). Bu yüzden mesajda paylaşılan ID, yanında "hesap" gibi bir banka sözü olsa da engellenmez. "garanti
  12345678" gibi 10 ile başlamayan bir hesap numarası ise engellenir. Yanına rakam eklenip gizlenen telefon numarası
  ("10100042 5321234567") yine engellenir.
- **Silinen hesabın numarası** kimseye verilmez. Aramada silinen hesap bulunmaz.
- **Özel ID** (mağazadaki "ID 777"): profilde özel ID görünür. Kişi onunla da bulunur.

## Nerede kullanılır

| Yer | Ne yapar |
| --- | --- |
| Uygulama: profil, oda kartı, oda paylaşımı, PK | Sunucunun verdiği ID'yi gösterir; odada sahibinin ID'sini. |
| Uygulama: oda araması | Listede olmayan bir numara yazılırsa sunucuya sorulur. Oda açıksa odaya, kapalıysa kişinin profiline gider. |
| Uygulama: ajans daveti, odalar arası PK araması | ID ile kişi ya da oda bulunur. |
| Uygulama Yönetim'i: Kullanıcılar, Yaptırımlar, İadeler, Ajans merkezi | Kişi ID'siyle aranır. Kullanıcılar ve Yaptırımlar'da kapanmış bir odanın eski 8 haneli ID'si de sahibini bulur; bu, eski APK'dan gelen şikâyetler için. Yaptırımlar silinmiş hesabı da bulur. İadeler'de 8 haneli ID kişinin alımlarını da getirir; kısa sayılar alım numarasıdır. |
| Finans paneli: hesap alanları | Ajans yayıncısı ve yöneticisi, BD, personel, Jeton Noktası, cüzdan denetimi, duyuru hedefi ve yaptırım yetkileri, uuid yerine kişinin ID'sini alır. Toptan jeton satışı, jetonlar geçmeden önce kişinin adını ve ID'sini gösterir. |
| GitHub Actions › **Yetki ver** | Kişinin ID'siyle (ya da hesap kimliğiyle) yetki verilir. |

## Uç noktalar (`server/api/public-no.mjs`)

- `GET /api/lookup?no=` (giriş yapmış herkes):
  - Bulur: kişinin 8 haneli ID'si, sahip olduğu özel ID ya da açık bir odanın eski 8 haneli ID'si (bu sırayla: önce
    kişinin numarası).
  - Döner: `{user: {id, name, avatarUrl, publicNo}, room: {id, title, code} | null}`. Oda açıksa `room` dolu gelir.
  - 404: o numarada kimse yoksa ya da o kişi seni engellediyse.
  - Dakikada en çok 30 arama.
- `GET /api/admin/lookup?no=` (yönetici ve panel):
  - Aynı arama, engel kuralı yok.
  - Döner: `{user: {id, name, username, publicNo, role}, room}`.
  - Panelde hesap alanı olan her sayfanın yetkisiyle açılır.
- `GET /api/admin/people/names?ids=<hesap,hesap…>` (yönetici ve panel):
  - Panelin defterindeki hesapların adı ve ID'si; silinmiş hesap da gelir, bilinmeyen atlanır. Bir seferde en çok 100.
  - Döner: `{people: [{id, name, publicNo}]}`. Ana panelin kaynak kayıtları kod yerine bunu gösterir.
- Cevaplardaki yeni alanlar:
  - Profil cevaplarında (`/api/me`, `/api/user`, listeler) `publicNo`.
  - Oda cevaplarında `code` (sahibinin numarası) ve `owner.publicNo`.

## Eski APK'lar

- 8 haneli numaralar yeni Play sürümüyle görünür. Eski uygulama sunucudan gelen numarayı yalnız 12 haneliyse alır; 8
  haneliyi tanımaz ve ID'yi yine kendisi hesaplar. Bu 12 haneli numara artık kimseyi bulmaz. Bu yüzden yeni sürüm
  çıkınca en düşük sürüm (min_version) yükseltilmeli.
- Eski uygulama odanın ID'sini 8 haneli kendi koduyla gösterir ve bu ID her açılışta değişir. Sunucu açık odaları bu
  eski ID'yle de bulur. 8 haneli bir arama önce kişi numarasına bakar, kimse yoksa eski oda koduna.
- Sunucu açık odaların eski ID'lerini en çok 30 saniye aklında tutar; az önce açılan oda da hemen bulunur, kapanan oda
  bulunmaz.

## Sınır

Sayaç 99999999'a kadar gider (yaklaşık 89,9 milyon hesap). İletişim filtresinin ID kuralı ise yalnız 10 ile başlayan
numaraları tanır: yaklaşık **900 bin hesap**. Hesap sayısı buna yaklaşmadan önce filtre kuralı (sunucu ve uygulama
`contact-filter` `userId`) genişletilmeli. Genişletilmezse daha büyük ID'ler, yanında banka sözü olduğunda hesap numarası
sayılıp engellenir.
