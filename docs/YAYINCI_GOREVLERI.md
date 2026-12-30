# Yayıncı görevleri

Sahipler, 30 Aralık 2026. Yayıncıyı çalışmaya teşvik eden günlük, haftalık ve aylık görevler. Uygulamada **Ben › Görev
Merkezi** (yayıncıya üç sekme) ve Yayıncı Merkezi'ndeki **Görevlerim** satırı; panelde **Ajans ve yayıncı › Yayıncı bonusu
ve görevleri › Görev ödemeleri** ve **Görev ayarları**. Ayar `host_tasks`, **kapalı başlar**.

## Kurallar

- **Kim:** haftalık bonus alabilen yayıncı (`host-bonus.mjs` `eligibleAt`). Ajans sahibi, test hesabı, doğrulaması eksik
  ya da engelli kadın hesap görmez. Başkaları Görev Merkezi'ni eskisi gibi görür.
- **Ödül elmas.** Haftalık bonusa, bonus baremine ve görevlerin kendi kazanç şartına sayılmaz; ajansa komisyon doğurmaz.
- **Şart:** haftalık ödüller o hafta en az 1.000, aylık ödüller o ay en az 5.000 elmas kazanana açılır; günlükler şartsız.
- **Dönem:** gün, Pazartesi başlayan hafta ve ay Türkiye saatiyle 00:00'da döner.
- **Alma:** biten görevde "Al". Alınmayan ödül dönem bitince kendiliğinden yatar, SimilarClub Sistem haber verir (görevler
  dönem biterken açıksa). Aynı kişi, görev ve dönem bir kez ödenir (`host_task_claims` birincil anahtarı).

## Neyin sayıldığı

| İş | Sayılan | Sayılmayan |
|---|---|---|
| Mikrofon, kamera | odada yanında başka gerçek biri varken açık geçen dakika (dakikada bir bakılır) | susturulmuş mikrofon, boş oda |
| Sesli, görüntülü arama | karşı tarafın jetonuyla konuşulan süre | ücretsiz arama |
| Hemen Tanış | en az 45 saniye konuşulan ayrı kişi (ücretsiz eşleşme 58 saniyede kapandığı için 1 dakika olamaz) | |
| Mesaj | önce yazan kişiye elle yazılan cevap, ayrı kişi | hazır ve otomatik mesaj, başka yayıncıya cevap |
| Hediye | jetonla hediye atan ayrı kişi | Çantam ve ücretsiz hediye |
| An | an paylaşılan ayrı gün | |

Yayıncının kendi telefonundaki başka hesaplar hiçbirinde sayılmaz. Kamera görevleri yalnız görüntülü mikrofonlar açıkken
(`room_video_on`) görünür.

## Görevler (başlangıç değerleri)

Hedef, elmas ve açık/kapalı panelden değişir; liste `host-tasks-rules.mjs` `HOST_TASKS`. Hepsini bitiren günde 340, haftada
2.110, ayda 7.000 elmas alır. "1 görüntülü arama yap" (jeton ve Kalp) sıradan kullanıcıda kalır; günlük görüntülü arama
görevi açıkken yayıncıda onun yerine geçer, ikisi aynı gün ödenmez.

## Kayıt ve maliyet

Elmaslar `diamond_ledger`'a "Yayıncı görevi: …" nedeniyle yazılır, finans paneline `publisher_bonus` / `host_task` olarak
gider (**panel sunucudan önce birleşir**). Ücretsiz jeton sayfasında ayrı kutu. `host_task_minutes` günün dakikaları,
`host_task_runs` kapanan dönemler (göç `347`). Testler: `test/host-tasks.test.mjs`, `test/money-fuzz.test.mjs`.
