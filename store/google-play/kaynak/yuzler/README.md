# Kurgusal profil portreleri

Tarih: 2026-12-01

Bu görseller, sahiplerinin talebi üzerine Codex üzerinden OpenAI görsel üretimi kullanılarak oluşturulmuştur. Tüm kişiler kurgusaldır; gerçek veya ünlü bir kişi referans alınmamıştır. Türkçe sosyal sesli sohbet uygulamasının mağaza ekran görüntülerinde temsili kullanım içindir. Görseller temsilidir.

10 kadın ve 4 erkek portresinin her biri ayrı dosyadır (üretilen 1254×1254 PNG'ler depoya 512×512 JPG olarak küçültülerek kondu). `onizleme.jpg` tüm 14 portreyi dosya adlarıyla gösterir.

| Dosya | Açıklama |
| --- | --- |
| [kadin-01.jpg](kadin-01.jpg) | Uzun dalgalı koyu kahverengi saçlı kadın, pencere kenarındaki kafede. |
| [kadin-02.jpg](kadin-02.jpg) | Düz siyah saçlı, gözlüklü kadın, bitkili ev ortamında. |
| [kadin-03.jpg](kadin-03.jpg) | Kestane saçları at kuyruğu yapılmış kadın, parkta. |
| [kadin-04.jpg](kadin-04.jpg) | Kızıl kısa bob saçlı, bereli kadın, sakin bir sokakta. |
| [kadin-05.jpg](kadin-05.jpg) | Boyalı sarı kıvırcık saçlı, halka küpeli kadın, pencere yanında. |
| [kadin-06.jpg](kadin-06.jpg) | Turkuaz başörtülü kadın, kafe terasında. |
| [kadin-07.jpg](kadin-07.jpg) | Kısa siyah kıvırcık saçlı kadın, bitkili ev ortamında. |
| [kadin-08.jpg](kadin-08.jpg) | Uzun düz kestane saçlı kadın, akşam şehir ışıkları önünde. |
| [kadin-09.jpg](kadin-09.jpg) | Kaküllü dalgalı kahverengi saçlı, yuvarlak gözlüklü kadın, park yolunda. |
| [kadin-10.jpg](kadin-10.jpg) | Kızıl saçları topuz yapılmış kadın, evde pencere yanında. |
| [erkek-01.jpg](erkek-01.jpg) | Kısa koyu kahverengi saçlı, hafif sakallı erkek, kafede. |
| [erkek-02.jpg](erkek-02.jpg) | Siyah kıvırcık saçlı, gözlüklü erkek, bitkili ev ortamında. |
| [erkek-03.jpg](erkek-03.jpg) | Kısa kestane saçlı, kısa sakallı erkek, parkta. |
| [erkek-04.jpg](erkek-04.jpg) | Geri taranmış koyu dalgalı saçlı erkek, akşam sokakta. |

## Üretim istemleri

Yöntem: Yerleşik OpenAI `image_gen` aracı, her portre için ayrı çağrı; CLI kullanılmadı.

Her çağrıda aşağıdaki ortak istem ile ilgili portre satırı birleştirildi:

```text
Use case: photorealistic-natural. Generate ONE standalone SQUARE 1024x1024 realistic casual smartphone profile portrait for illustrative store screenshots of a Turkish social voice-chat app. Head and shoulders, complete head visible and centered with comfortable margin for circular avatar cropping. One entirely fictional adult who plausibly lives in Turkey, Turkish / Mediterranean appearance, original face not based on or intentionally resembling any actual or famous person. Friendly natural expression, relaxed casual selfie feel, realistic skin texture, soft natural light, softly blurred background. Fully casually dressed with covered chest, no sexualization, no cleavage emphasis, no lingerie, no swimwear, no suggestive poses. No other people, no text, logos, brands, watermarks, or collage. Subject and setting: 
```

### kadin-01.jpg

```text
28-year-old woman, long wavy dark brown hair, warm olive complexion, small earrings, crew-neck blue casual sweater, café by a window
```

### kadin-02.jpg

```text
30-year-old woman, straight black hair, light olive complexion, rectangular eyeglasses, high-neck cream casual shirt, home with plants
```

### kadin-03.jpg

```text
26-year-old woman, chestnut ponytail, freckles and rounded face, modest green crew-neck sweatshirt, sunny park
```

### kadin-04.jpg

```text
32-year-old woman, auburn short bob, angular face, dark beret, fully buttoned casual denim shirt, quiet urban street
```

### kadin-05.jpg

```text
27-year-old woman, dyed blonde shoulder-length curls, olive skin, small hoop earrings, burgundy crew-neck sweater, near window
```

### kadin-06.jpg

```text
29-year-old woman, neatly wrapped muted teal headscarf covering hair and neck, distinct oval face, modest long-sleeve beige casual blouse, café terrace
```

### kadin-07.jpg

```text
24-year-old woman, short black curly hair, round face, medium olive skin, modest terracotta crew-neck T-shirt, home with plants
```

### kadin-08.jpg

```text
33-year-old woman, long straight chestnut hair, distinct broad cheekbones, small stud earrings, high-neck navy casual top, evening city lights with soft remaining natural dusk light
```

### kadin-09.jpg

```text
25-year-old woman, dark brown wavy shoulder-length hair with bangs, narrow face, round eyeglasses, lavender crew-neck cardigan, park walkway
```

### kadin-10.jpg

```text
31-year-old woman, auburn hair loosely tied in a bun, olive complexion, distinct strong nose, casual fully buttoned striped cotton shirt without logos, bright window at home
```

### erkek-01.jpg

```text
28-year-old man, short dark brown hair, light stubble, olive complexion, navy crew-neck T-shirt, café window
```

### erkek-02.jpg

```text
32-year-old man, black curly hair, clean-shaven, round glasses, rounded face, fully buttoned casual green shirt, home with plants
```

### erkek-03.jpg

```text
26-year-old man, short chestnut hair, neatly trimmed short beard, angular face, burgundy crew-neck sweatshirt, park
```

### erkek-04.jpg

```text
34-year-old man, dark wavy hair brushed back, clean-shaven, broad face, beige crew-neck casual sweater, urban street at dusk with soft natural light and blurred city lights
```

