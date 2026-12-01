# Mağaza görsellerinin kaynağı

- `ekranlar/tel-*.png`: sahibin telefonundan alınan gerçek ekranlar, düzenlenmiş hâli (921×1938, durum çubuğundaki
  bildirim simgeleri ve alttaki sistem çubuğu kaldırıldı; gerçek kullanıcı adları, fotoğrafları ve oda adı
  kurgusallarla değiştirildi). Düzenlenmemiş asılları depoya konmadı (gerçek kullanıcıların fotoğrafları var).
- `yuzler/`: Codex (OpenAI görsel üretimi) ile üretilmiş kurgusal portreler; ayrıntı `yuzler/README.md`.
- `sanat/`: uygulamanın kendi tepki çıkartmaları, hediye görselleri, avatar çerçeveleri ve kalpleri (`app/assets`).
- `marka/`: uygulamanın ikonu (`app/assets/icon.png`, `android-icon-foreground.png`, `brand/logo.png`).
- `fontlar/`: Plus Jakarta Sans, SIL Open Font License 1.1 (`OFL.txt`).
- `codex-istegi*.md`, `codex-cevap*.txt`: Codex'e verilen tasarım istekleri ve cevapları.

Yeniden üretmek (Pillow gerekir):

- Ekran kareleri: `python store/google-play/kaynak/cercevele.py` (`tel-*.png` → `ekran-*.png`, `tasarim-onizleme.jpg`).
- Öne çıkan görsel ve ikon: `python store/google-play/kaynak/gorselleri-uret.py` (Codex'in betiği; Windows'ta
  System.Drawing ile çizer, ikonu değiştirmez, dosyaları doğrular).
