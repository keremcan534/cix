# Aramada jeton bitince: "Jeton yükle" ve "Jetonun hazır"

Sahiplerin isteği, 31 Aralık 2026. Yayıncı erkeği arayabiliyor ve dakikayı erkek ödüyor; jetonu yoksa açtığı arama aynı
anda bitiyordu ve ekranda yapacak bir şey yoktu ("Tekrar ara" da sıcaklık kuralına takılabiliyordu).

## Ne görünür

| Durum | Ekran |
| --- | --- |
| Gelen aramayı jetonsuz açtı, hiç başlamadı | "<ad> seni aradı" · "Konuşmak için jeton yükle." · **Jeton yükle** · Mesaj gönder · Kapat |
| Süren ücretli arama jetondan bitti (ödeyen) | "<ad>" · "Jetonun bittiği için görüşme bitti" · **Jeton yükle** · Mesaj gönder · Kapat |
| Küçültülmüş arama jetondan bitti | Küçük kartta aynı cümle ve **Jeton yükle** |
| Ücretli Hemen Tanış jetondan bitti | Hemen Tanış ekranında "Jetonun bittiği için görüşme bitti" ve **Jeton yükle** |
| Yayıncının tarafı (arama hiç başlamadı) | "Jetonu olmadığı için görüşme başlamadı" |
| Jeton yüklendi | "Jetonun hazır" · "Haber ver, <ad> seni yeniden arasın." · **Haber ver** “Şimdi müsaitim, arayabilirsin” · Kapat |

- Sahiplerin sözü: "Senden ücret alınmadı" yazılmaz, dakika ücreti gösterilmez.
- Jetondan biten aramada ödeyene "Tekrar ara" çıkmaz: yine reddedilirdi.
- Ada ek getirilmez ("Ayşe'ye" yerine "Haber ver, Ayşe seni…"), böylece her adda doğru okunur.

## Haber ver

- Ücretsizdir; jeton, elmas, sıcaklık, görev ya da cevap ödülü oluşmaz, otomatik mesajı durdurmaz ve başlatmaz.
- Yayıncıya bildirim gider, sohbette yeşil simgeli not olarak durur; dokununca ya da "Ara"ya basınca yayıncı kendisi arar.
  Kendiliğinden arama başlamaz.
- Bir kesilen arama için bir kez. Sunucu bakar: aramayı o yapmış, bu kişi cevaplamış ve ödeyecekmiş, jetondan bitmiş, son 24
  saatte, arada başka görüşme olmamış, engel yok, mesaj ve arama izni açık, bir dakikaya yeten jetonu var, günlük
  harcama sınırı dolmamış. Hemen Tanış'ta ve kendi yaptığı aramada haber verme yoktur.
- Ekran cüzdanda jeton gelince açılır. Uygulama kapatılmış ya da jeton geç gelmişse (Coins Bank, web mağazası), 24 saat
  içinde ana sekmelerden birindeyken açılır; oda, sohbet ya da görüşme üstüne açılmaz. Kapatılırsa o arama için yeniden gelmez.
- Yayıncı geri arayınca kart bu ekranın ve biten aramanın ekranının üstünde görünür (önceden arama ekranı açıkken gizliydi).

## Eski uygulamalar, ekip hesapları, panel

- Eski uygulama yayıncıda notu düz mesaj olarak gösterir ("📞 Şimdi müsaitim, arayabilirsin"); erkekte yeni ekranlar çıkmaz.
- Ekip ve test hesabı gerçek hesapla zaten ücretli arama yapamaz, bu yüzden aralarında haber de oluşmaz.
- Panelde yeni bir şey yok; not, kişinin mesajları arasında görünür.

## Kod

- Sunucu: `server/api/one-on-one.mjs` (`readyOf`, `GET` ve `POST /api/calls/ready`), göç `348_ready_line`; test `call-ready.test.mjs`.
- Uygulama: `lib/live/call-ready.ts`, `app/jeton-hazir.tsx`, `components/ready-offer.tsx`, `components/live-call.tsx`,
  `call-end.tsx`, `call-mini.tsx`, `match-lobby.tsx`, `incoming-call.tsx`; test `app/tests/call-ready.test.ts`.
- Sıra: önce sunucu, sonra yeni AAB ve IPA. Sunucusu eski olan uygulamada "Jetonun hazır" hiç açılmaz.
- Web sürümünde yerel sunucuyla baştan sona denendi; gerçek telefonda, gerçek satın alma ve gerçek bildirimle denenmedi.
