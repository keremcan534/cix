# İlişki puanı: kazanımlar, gece kayıpları, bitiş

Sahiplerin 6 Aralık 2026 tablosu. Kod: `server/api/relationship-rules.mjs` (sayılar), `relationship-xp.mjs` (kazanım),
`relationship-decay.mjs` (gece kayıpları ve bitiş), göç `229_relationship_decay.sql`. Bütün sayılar Yönetim paneli ›
Canlı ayarlar › İlişki kuralları'ndan değişir.

## Seviyeler

| Seviye | Ad | Gereken puan | Her gün tam puanla |
|---|---|---|---|
| Lv.1 | İlk Kıvılcım | 0 | — |
| Lv.2 | Yakınlaşma | 500 | 1 gün |
| Lv.3 | Gönül Bağı | 1.500 | 3 gün |
| Lv.4 | Uyum | 5.000 | 10 gün |
| Lv.5 | Derin Bağ | 15.000 | 30 gün |
| Lv.6 | Kristal Kalp | 45.000 | 90 gün |
| Lv.7 | Altın Kalp | 60.000 | 120 gün |
| Lv.8 | Elmas Kalp | 90.000 | 180 gün |
| Lv.9 | Sonsuz Bağ | 135.000 | 270 gün |
| Lv.10 | Efsanevi Aşk | 200.000 | 400 gün |

## Kazanımlar (günde en çok 500)

| Hedef | Nasıl | Günde en çok |
|---|---|---|
| Gün içi aktiflik | İkisi de gün içinde bir şey yaparsa | 5 |
| İlişki Merkezi | İkisi de gün içinde açarsa | 5 |
| Hediye | Birbirine gönderilen her 250 jeton 1 puan | 375 (93.750 jeton) |
| Mesajlaşma | İkisi de yazınca karşılıklı her mesaj 1 puan | 10 |
| Sesli/görüntülü görüşme | Birbirleriyle birebir görüşmenin her tam dakikası 2 puan (görüşme bitince yazılır) | 60 (30 dakika) |
| Aynı odada zaman | Aynı sesli odada birlikte her dakika 1 puan | 10 |
| Ortak görevler | Birlikte tamamlanan görevler | 20 |
| An paylaşımı | Birinin yazdığı anıyı diğeri onaylarsa (tek taraflı sayılmaz) | 15 |

Eski kaynaklar (odada mikrofonda birlikte konuşma, ortak oyun, ilişki etkinliği) tabloda yok: günlük sınırları 0, yani
puan getirmez. Panelden açılabilir; açılırsa toplam 500'ü aşmaz ama hedefleri tamamlamayı zorlaştırabilir.

## Gece kayıpları

Her gece 00.00'dan sonra (Türkiye saati) bir önceki günün hedeflerine bakılır. Tamamlanmayan her hedef için:

| Hedef | Kayıp |
|---|---|
| Gün içi aktiflik | −10 |
| İlişki Merkezi açılmadı | −10 |
| Hediye: o gün hediyeden en az 40 puan (10.000 jeton) gelmediyse | −80 |
| Mesajlaşma (10 puan dolmadıysa) | −40 |
| Görüşme (60 puan, 30 dakika dolmadıysa) | −120 |
| Aynı odada zaman (10 puan dolmadıysa) | −20 |
| Ortak görevler (20 puan dolmadıysa) | −40 |
| An paylaşımı (15 puan dolmadıysa) | −30 |

- Bir hedef yarım kaldıysa kaybın tamamı düşer (sahiplerin tablosu: "yerine getirilmediği takdirde").
- Puan düşünce seviye de düşer (ör. Lv.9'dan Lv.8'e). İlerleme çubuğu o seviyede geri gider, puan bir alt seviyenin
  sınırının altına inince bir alt seviyeye geçer. Düşen seviye iki tarafa da bir kez bildirilir. Yeniden kazanarak
  yükselirler.
- **Puan 0'a düşerse ilişki biter** (ikisine bildirim, "İlişkiniz sona erdi"). Hiç puanı olmayan yeni bir çift bu yüzden
  bitmez; onu 3 gün kuralı bitirir.
- **3 gün üst üste ikisi de hiçbir şey yapmazsa ilişki biter.** Bir gece önce ikisine de "İlişkiniz bitmek üzere" uyarısı
  gider.
- Kabul günü ve kuralın geldiği gün sayılmaz: ilk değerlendirilen gün tam bir gündür. Kural yayına çıktığı gün
  mevcut ilişkilere dokunulmaz; o gün sayılmaz, ertesi gün sayılmaya başlar.
- Sunucu bir gece kapalı kalırsa yalnız son gün değerlendirilir; daha eski günler sonradan düşülmez.
- Kayıplar kapatılabilir: Canlı ayarlar › İlişki kuralları › Puan kaybı (her gece) › Puan kaybı. Her kaybın miktarı ve
  3 gün süresi aynı yerde.

## İlişki Merkezi

- **Bugünkü deneyim:** her hedefin bugünkü puanı, tamamlanmadıysa altında kırmızıyla "Tamamlanmazsa −40" gibi gece kaybı,
  üstte "Bugün tamamlanmayan hedefler bu gece −350 İDP düşürecek" toplamı.
- **"?" işareti:** kuralların bugünkü hali (sunucu Canlı ayarlar'dan yazar; panelde bir sayı değişince metin de değişir).
- **Kazanımlar ve kayıplar / Puan geçmişi** (eski adı "Son kazanılan deneyim / Tüm geçmiş"): her satır "+10 Mesajlaşma
  (10 mesaj)", "−120 Sesli/görüntülü görüşme hedefi tamamlanmadı" gibi, günüyle. Günün mesajları ve oda dakikaları tek
  satırda toplanır.

## Eski uygulamalar

Kazanım ve kayıplar sunucuda işler; eski uygulamada da puan ve seviye doğru görünür, geçmişte kayıp satırları eksi olarak
listelenir. Eski uygulamada "?" ekranı, gece kaybı uyarıları ve görüşme satırı yoktur; Merkezin altında eski "puan
düşmez" yazısı kalır. Yeni ekranlar ilk mağaza güncellemesiyle gelir.
