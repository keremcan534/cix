// The web store's legal pages (web-store-pages.mjs, /store/legal/<page>). The owners chose to show them without a
// draft notice (9 Dec 2026); store settings legal.approved only records that their lawyer approved them. The company's details come from
// the store settings (Coins Bank › Ayarlar › Şirket): an empty one shows as a gap to fill, never as made-up data.
// A change of substance needs a new legal.version, so new orders ask for the consent again (web-store.mjs).
//
// Each page: { title: { tr, en }, sections: [{ h: { tr, en }, p: { tr: [...], en: [...] } }] }. In the text,
// {name}, {address}, {taxOffice}, {taxNo}, {mersis}, {email}, {phone}, {kep}, {etbis}, {minAge}, {version} and
// {store} are filled in.

export const LEGAL_PAGES = {
  kosullar: {
    title: { tr: 'Satış ve kullanım koşulları', en: 'Terms of sale and use' },
    sections: [
      {
        h: { tr: 'Taraflar ve kapsam', en: 'Parties and scope' },
        p: {
          tr: [
            'Bu koşullar, {name} (“SimilarClub”) ile {store} adresindeki web mağazasından jeton satın alan kullanıcı arasındaki ilişkiyi düzenler. Mağazayı kullanarak bu koşulları kabul etmiş olursun.',
            'Web mağazası yalnızca SimilarClub uygulamasında kullanılan dijital jetonların satışı içindir. Jetonlar SimilarClub hesabına yüklenir ve yalnızca uygulamanın içinde kullanılabilir.',
          ],
          en: [
            'These terms govern the relationship between {name} (“SimilarClub”) and the user who buys coins from the web store at {store}. By using the store you accept these terms.',
            'The web store sells digital coins used only in the SimilarClub app. Coins are added to a SimilarClub account and can be used only inside the app.',
          ],
        },
      },
      {
        h: { tr: 'Kimler satın alabilir', en: 'Who may buy' },
        p: {
          tr: [
            'Satın alma yalnızca {minAge} yaşını doldurmuş kişiler içindir. Doğum tarihi profilinde kayıtlı olmayan ya da {minAge} yaşından küçük görünen hesaplar satın alma yapamaz.',
            'Satın alma yalnızca kendi SimilarClub hesabın için yapılır. Giriş, uygulamaya gönderilen tek kullanımlık kodla yapılır; kodu kimseyle paylaşma.',
            'Mağaza, ayarlarda açık olan ülkelerdeki hesaplara satış yapar. Kısıtlı ya da askıya alınmış hesaplar satın alma yapamaz.',
          ],
          en: [
            'Only people aged {minAge} or over may buy. Accounts without a birth date on their profile, or that appear younger than {minAge}, cannot buy.',
            'You buy only for your own SimilarClub account. You sign in with a one-time code sent to the app; never share that code.',
            'The store sells to accounts in the countries it is open to. Restricted or suspended accounts cannot buy.',
          ],
        },
      },
      {
        h: { tr: 'Fiyat ve ödeme', en: 'Price and payment' },
        p: {
          tr: [
            'Paketlerin fiyatı ve içerdiği jeton sayısı ödeme sayfasına geçmeden önce gösterilir. Fiyatı SimilarClub belirler; siparişte geçerli olan, sipariş özetinde gördüğün fiyattır.',
            'Ödeme, anlaşmalı ödeme kuruluşunun sayfasında yapılır. Kart bilgilerin SimilarClub’a iletilmez ve SimilarClub tarafından saklanmaz.',
            'Jetonlar, ödeme kuruluşu ödemeyi onayladıktan sonra yüklenir. Tarayıcının ödeme sonrası sayfaya dönmesi tek başına ödemenin onaylandığı anlamına gelmez.',
          ],
          en: [
            'Each package’s price and number of coins are shown before you go to the payment page. SimilarClub sets prices; the price that applies is the one in your order summary.',
            'You pay on the payment institution’s page. Your card details are never sent to or stored by SimilarClub.',
            'Coins are added after the payment institution confirms the payment. Returning to the store from the payment page does not by itself mean the payment was confirmed.',
          ],
        },
      },
      {
        h: { tr: 'Jetonların niteliği', en: 'What coins are' },
        p: {
          tr: [
            'Jetonlar SimilarClub’daki dijital içerik ve hizmetlerin (hediyeler, mağaza ürünleri ve benzeri) kullanım hakkıdır. Elektronik para değildir, nakde çevrilemez, faiz getirmez ve başka bir hesaba satılamaz.',
            'Jeton satın almak bir yatırım ya da kazanç aracı değildir. Bu mağaza yalnızca jeton satar; uygulamadaki yayıncı kazançları ve para çekme işlemleri ayrı kurallara bağlıdır ve bu mağazadan yapılmaz.',
          ],
          en: [
            'Coins are a right to use digital content and services in SimilarClub (gifts, shop items and the like). They are not electronic money, cannot be exchanged for cash, earn no interest and cannot be sold to another account.',
            'Buying coins is not an investment or a way to earn. This store only sells coins; streamer earnings and withdrawals in the app follow their own rules and are not done here.',
          ],
        },
      },
      {
        h: { tr: 'Güvenlik ve kötüye kullanım', en: 'Security and misuse' },
        p: {
          tr: [
            'SimilarClub dolandırıcılığı önlemek için işlem, günlük ve aylık tutar sınırları uygular; şüpheli görünen bir ödemeyi yüklemeden önce inceleyebilir. İnceleme süresince jetonlar yüklenmez; ödeme onaylanmazsa iade edilir.',
            'Başkasına ait kartla yapılan ödemeler, haksız ters ibrazlar ve sistemi kötüye kullanma girişimleri hesabın kısıtlanmasına yol açabilir. İade ya da ters ibraz edilen bir ödemenin jetonları hesaptan geri alınır.',
          ],
          en: [
            'To prevent fraud SimilarClub applies per-order, daily and monthly limits and may review a payment that looks suspicious before adding coins. Coins are not added during a review; if the payment is not approved it is refunded.',
            'Payments with someone else’s card, unjustified chargebacks and attempts to abuse the system may lead to the account being restricted. The coins of a refunded or charged-back payment are taken back from the account.',
          ],
        },
      },
      {
        h: { tr: 'Değişiklikler ve uyuşmazlıklar', en: 'Changes and disputes' },
        p: {
          tr: [
            'Bu koşullar güncellenebilir; güncel sürüm ({version}) bu sayfadadır. Verilmiş siparişlere, sipariş anında kabul ettiğin sürüm uygulanır.',
            'Uyuşmazlıklarda Türkiye Cumhuriyeti hukuku uygulanır. Tüketici olarak, Ticaret Bakanlığınca ilan edilen parasal sınırlar içinde yerleşim yerindeki ya da işlemin yapıldığı yerdeki tüketici hakem heyetine, bu sınırların üzerindeki uyuşmazlıklarda tüketici mahkemesine başvurabilirsin.',
          ],
          en: [
            'These terms may be updated; the current version ({version}) is on this page. Orders already placed keep the version accepted at the time.',
            'Turkish law applies to disputes. As a consumer you may apply to the consumer arbitration committee where you live or where the purchase was made, within the monetary limits announced by the Ministry of Trade, and to the consumer courts above them.',
          ],
        },
      },
    ],
  },

  'on-bilgilendirme': {
    title: { tr: 'Ön bilgilendirme formu', en: 'Pre-contract information' },
    sections: [
      {
        h: { tr: 'Satıcı', en: 'Seller' },
        p: {
          tr: ['Unvan: {name}', 'Adres: {address}', 'Vergi dairesi ve numarası: {taxOffice} / {taxNo}', 'MERSİS numarası: {mersis}', 'E-posta: {email}', 'Telefon: {phone}', 'KEP adresi: {kep}'],
          en: ['Name: {name}', 'Address: {address}', 'Tax office and number: {taxOffice} / {taxNo}', 'MERSIS number: {mersis}', 'Email: {email}', 'Phone: {phone}', 'Registered email (KEP): {kep}'],
        },
      },
      {
        h: { tr: 'Ürün, fiyat ve ödeme', en: 'Product, price and payment' },
        p: {
          tr: [
            'Ürün: SimilarClub hesabına yüklenen dijital jeton paketi. Paketin jeton sayısı ve toplam fiyatı, ödeme sayfasına geçmeden önce sipariş özetinde gösterilir.',
            'Ödeme: anlaşmalı ödeme kuruluşunun sayfasında, orada sunulan yöntemlerle. Teslimat ya da kargo ücreti yoktur.',
            'Teslim: ödeme kuruluşu ödemeyi onayladığında jetonlar hesabına elektronik ortamda, anında yüklenir. İnceleme gereken ödemelerde yükleme inceleme bitince yapılır.',
          ],
          en: [
            'Product: a digital coin package added to a SimilarClub account. The number of coins and the total price are shown in the order summary before you go to the payment page.',
            'Payment: on the payment institution’s page, with the methods offered there. There is no delivery or shipping fee.',
            'Delivery: when the payment institution confirms the payment, coins are added to your account electronically and at once. When a payment needs a review, they are added when the review ends.',
          ],
        },
      },
      {
        h: { tr: 'Cayma hakkı', en: 'Right of withdrawal' },
        p: {
          tr: [
            'Mesafeli Sözleşmeler Yönetmeliği’nin 15. maddesinin (ğ) bendi gereğince, elektronik ortamda anında ifa edilen hizmetlerde ve tüketiciye anında teslim edilen gayrimaddi mallarda cayma hakkı kullanılamaz.',
            'Ödemeden önce jetonların hemen yüklenmesini istediğini ve yükleme yapıldıktan sonra cayma hakkının olmadığını açıkça onaylarsın. Bu onay olmadan sipariş verilemez.',
          ],
          en: [
            'Under article 15(ğ) of the Turkish Distance Contracts Regulation, the right of withdrawal does not apply to services performed instantly in an electronic environment and to intangible goods delivered instantly to the consumer.',
            'Before paying you expressly confirm that you want the coins added at once and that you have no right of withdrawal once they are added. An order cannot be placed without this confirmation.',
          ],
        },
      },
      {
        h: { tr: 'Şikâyet ve başvuru', en: 'Complaints' },
        p: {
          tr: ['Şikâyetlerini {email} adresine ya da uygulamadaki Destek bölümüne iletebilirsin. Tüketici hakem heyetine ve tüketici mahkemesine başvuru hakkın saklıdır.'],
          en: ['Send complaints to {email} or through Support in the app. Your right to apply to the consumer arbitration committee and consumer courts is reserved.'],
        },
      },
    ],
  },

  'mesafeli-satis': {
    title: { tr: 'Mesafeli satış sözleşmesi', en: 'Distance sales contract' },
    sections: [
      {
        h: { tr: 'Taraflar', en: 'Parties' },
        p: {
          tr: [
            'Satıcı: {name}, {address}, {email}, MERSİS {mersis}.',
            'Alıcı: web mağazasına SimilarClub hesabıyla giriş yapan ve siparişi veren kişi. Alıcının hesap bilgileri ve sipariş ayrıntıları sipariş kaydında yer alır.',
          ],
          en: [
            'Seller: {name}, {address}, {email}, MERSIS {mersis}.',
            'Buyer: the person who signs in to the web store with a SimilarClub account and places the order. The buyer’s account details and the order details are kept on the order record.',
          ],
        },
      },
      {
        h: { tr: 'Konu', en: 'Subject' },
        p: {
          tr: ['Bu sözleşmenin konusu, alıcının sipariş özetinde jeton sayısı ve fiyatı belirtilen dijital jeton paketini satın alması ve jetonların alıcının SimilarClub hesabına yüklenmesidir.'],
          en: ['The subject of this contract is the buyer’s purchase of the digital coin package whose coins and price are stated in the order summary, and the adding of those coins to the buyer’s SimilarClub account.'],
        },
      },
      {
        h: { tr: 'Tarafların yükümlülükleri', en: 'Obligations' },
        p: {
          tr: [
            'Satıcı, ödeme kuruluşu ödemeyi onayladığında jetonları alıcının hesabına yükler ve işlem numarasıyla birlikte bir makbuz sunar.',
            'Alıcı, siparişi kendi hesabı için ve kendisine ait bir ödeme aracıyla verdiğini, {minAge} yaşını doldurduğunu ve verdiği bilgilerin doğru olduğunu kabul eder.',
            'Ödemenin bankaca ya da ödeme kuruluşunca iade edilmesi veya ters ibraz edilmesi hâlinde, ilgili jetonlar hesaptan geri alınır; jetonlar harcanmışsa eksik kalan tutar için hesap kısıtlanabilir.',
          ],
          en: [
            'The seller adds the coins to the buyer’s account when the payment institution confirms the payment, and provides a receipt with the transaction number.',
            'The buyer confirms ordering for their own account with a means of payment of their own, being aged {minAge} or over, and that the information given is true.',
            'If the payment is refunded or charged back by the bank or payment institution, the coins are taken back from the account; if they were spent, the account may be restricted for what is missing.',
          ],
        },
      },
      {
        h: { tr: 'Cayma hakkı', en: 'Right of withdrawal' },
        p: {
          tr: ['Jetonlar elektronik ortamda anında teslim edilen gayrimaddi mal olduğundan, alıcının açık onayıyla yükleme yapıldıktan sonra cayma hakkı kullanılamaz (Mesafeli Sözleşmeler Yönetmeliği md. 15/1-ğ). Ödeme alındığı hâlde jetonlar yüklenemezse ödeme iade edilir.'],
          en: ['Coins are intangible goods delivered instantly in an electronic environment, so once added with the buyer’s express consent the right of withdrawal cannot be used (Distance Contracts Regulation art. 15/1-ğ). If payment was taken but the coins cannot be added, the payment is refunded.'],
        },
      },
      {
        h: { tr: 'Yürürlük', en: 'Effect' },
        p: {
          tr: ['Alıcı, sipariş özetinde bu sözleşmeyi ve ön bilgilendirme formunu onaylayıp ödeme sayfasına geçtiğinde sözleşme kurulur. Sözleşme ve sipariş kaydı satıcı tarafından saklanır; alıcı makbuzuna Siparişlerim bölümünden ulaşabilir.'],
          en: ['The contract is made when the buyer confirms it and the pre-contract information in the order summary and goes on to the payment page. The seller keeps the contract and the order record; the buyer finds the receipt under My orders.'],
        },
      },
    ],
  },

  iade: {
    title: { tr: 'İptal ve iade', en: 'Cancellations and refunds' },
    sections: [
      {
        h: { tr: 'Ne zaman iade edilir', en: 'When we refund' },
        p: {
          tr: [
            'Ödemen alındığı hâlde jetonlar hesabına yüklenmediyse, tutar ödeme kuruluşuna yaptığın ödeme yöntemine iade edilir.',
            'Aynı sipariş için iki kez ödeme alındıysa ya da tutar siparişle tutmuyorsa fazla ödeme iade edilir.',
            'Jetonlar yüklendikten sonra cayma hakkı yoktur. Hatalı bir yükleme olduğunu düşünüyorsan sipariş numaranla destekle iletişime geç; her başvuru incelenir.',
          ],
          en: [
            'If you were charged but the coins were not added to your account, the amount is refunded to the payment method you used.',
            'If the same order was charged twice, or the amount does not match the order, the excess is refunded.',
            'There is no right of withdrawal once coins are added. If you think something went wrong, contact support with your order number; every request is reviewed.',
          ],
        },
      },
      {
        h: { tr: 'İadede jetonlar', en: 'Coins on a refund' },
        p: {
          tr: ['Bir ödeme iade ya da ters ibraz edildiğinde o siparişin jetonları hesaptan geri alınır. Jetonların bir kısmı harcanmışsa, eksik kalan kısım ekip tarafından incelenir.'],
          en: ['When a payment is refunded or charged back, that order’s coins are taken back from the account. If some were spent, the shortfall is reviewed by the team.'],
        },
      },
      {
        h: { tr: 'Süre', en: 'Timing' },
        p: {
          tr: ['İade, ödeme kuruluşuna iletildiği gün yapılır; tutarın kartına ya da hesabına geçmesi bankana göre birkaç iş günü sürebilir.'],
          en: ['A refund is sent to the payment institution on the day it is made; it may take a few business days to reach your card or account, depending on your bank.'],
        },
      },
    ],
  },

  gizlilik: {
    title: { tr: 'Gizlilik ve kişisel veriler', en: 'Privacy and personal data' },
    sections: [
      {
        h: { tr: 'Veri sorumlusu', en: 'Data controller' },
        p: {
          tr: ['6698 sayılı Kişisel Verilerin Korunması Kanunu kapsamında veri sorumlusu {name}’dir ({address}, {email}).'],
          en: ['Under Turkish data protection law (KVKK, Law No. 6698) the data controller is {name} ({address}, {email}).'],
        },
      },
      {
        h: { tr: 'Hangi verileri işliyoruz', en: 'What we process' },
        p: {
          tr: [
            'Hesap bilgilerin (SimilarClub ID’n, adın, profil fotoğrafın, doğum tarihin), sipariş bilgilerin (paket, tutar, tarih, durum, işlem numarası), giriş ve sipariş sırasında IP adresin ve tarayıcı bilgin.',
            'Kart bilgilerini işlemeyiz: kart bilgileri yalnızca ödeme kuruluşunun sayfasında girilir ve bize iletilmez. Ödeme kuruluşundan yalnızca ödemenin sonucu, tutarı ve kartın ülkesi gibi doğrulama bilgileri gelir.',
          ],
          en: [
            'Your account details (SimilarClub ID, name, profile photo, birth date), your order details (package, amount, date, status, transaction number), and your IP address and browser details at sign-in and when ordering.',
            'We do not process card details: they are entered only on the payment institution’s page and are not sent to us. From the payment institution we receive only the result, the amount and checks such as the card’s country.',
          ],
        },
      },
      {
        h: { tr: 'Neden ve ne kadar süre', en: 'Why and for how long' },
        p: {
          tr: [
            'Bu verileri sözleşmenin kurulması ve ifası, yasal yükümlülükler (vergi ve ticaret mevzuatı), dolandırıcılığın önlenmesi ve hesabının güvenliği için işleriz.',
            'Sipariş ve ödeme kayıtları ilgili mevzuatın öngördüğü süre boyunca saklanır; sonra silinir ya da anonim hâle getirilir.',
          ],
          en: [
            'We process this data to make and perform the contract, for legal obligations (tax and commercial law), to prevent fraud and to keep your account safe.',
            'Order and payment records are kept for the period the law requires, then deleted or anonymised.',
          ],
        },
      },
      {
        h: { tr: 'Paylaşım ve haklar', en: 'Sharing and your rights' },
        p: {
          tr: [
            'Verilerin yalnızca ödemenin yapılması için ödeme kuruluşuyla, yasal zorunluluk hâlinde yetkili kurumlarla paylaşılır.',
            'KVKK’nın 11. maddesindeki haklarını (bilgi isteme, düzeltme, silme, itiraz) {email} adresine yazarak kullanabilirsin. Verilerinin bir kopyasını uygulamadaki Verilerim bölümünden de alabilirsin.',
            'Mağaza yalnızca oturumun için gerekli bir çerez (sc_store) ve dil tercihin için bir çerez (sc_lang) kullanır; reklam ya da takip çerezi kullanılmaz.',
          ],
          en: [
            'Your data is shared only with the payment institution to make the payment, and with authorities where the law requires.',
            'You can use your rights under article 11 of KVKK (to ask, correct, delete, object) by writing to {email}. You can also download a copy of your data in the app under My data.',
            'The store uses one cookie needed for your session (sc_store) and one for your language (sc_lang); no advertising or tracking cookies.',
          ],
        },
      },
    ],
  },

  iletisim: {
    title: { tr: 'Şirket ve destek', en: 'Company and support' },
    sections: [
      {
        h: { tr: 'Şirket bilgileri', en: 'Company details' },
        p: {
          tr: ['Unvan: {name}', 'Adres: {address}', 'Vergi dairesi ve numarası: {taxOffice} / {taxNo}', 'MERSİS numarası: {mersis}', 'KEP adresi: {kep}', 'ETBİS kaydı: {etbis}'],
          en: ['Name: {name}', 'Address: {address}', 'Tax office and number: {taxOffice} / {taxNo}', 'MERSIS number: {mersis}', 'Registered email (KEP): {kep}', 'E-commerce registry (ETBİS): {etbis}'],
        },
      },
      {
        h: { tr: 'Destek', en: 'Support' },
        p: {
          tr: ['E-posta: {email}', 'Telefon: {phone}', 'Bir siparişle ilgili yazarken sipariş numaranı (SC- ile başlar) ekle; makbuzunda ve Siparişlerim’de yazar.', 'SimilarClub çalışanları senden giriş kodunu, şifreni ya da kart bilgilerini asla istemez.'],
          en: ['Email: {email}', 'Phone: {phone}', 'When writing about an order, include its number (it starts with SC-); it is on your receipt and under My orders.', 'SimilarClub staff will never ask for your sign-in code, password or card details.'],
        },
      },
    ],
  },
};

/** The pages in the order the footer lists them. */
export const LEGAL_ORDER = ['kosullar', 'on-bilgilendirme', 'mesafeli-satis', 'iade', 'gizlilik', 'iletisim'];

/** Fills a page's text for `lang` with the settings' company details: { title, sections: [{ h, p: [...] }] }. */
export function legalPage(key, lang, { company = {}, minAge = 18, version = '', store = '' } = {}) {
  const page = LEGAL_PAGES[key];
  if (!page) return null;
  const gap = lang === 'en' ? '[to be added]' : '[eklenecek]';
  const values = { ...company, minAge: String(minAge), version, store: store || 'similarclub' };
  const fill = (s) => s.replace(/\{(\w+)\}/g, (_, k) => (typeof values[k] === 'string' && values[k].trim() ? values[k].trim() : gap));
  return {
    title: page.title[lang],
    sections: page.sections.map((x) => ({ h: x.h[lang], p: x.p[lang].map(fill) })),
  };
}
