// Destek yanıtındaki uygulama içi düğme (owners, 16 Dec 2026): an answer on a support ticket may carry one button that
// opens a screen of the app ("Ajans başvurusu yap" opens the agency application). Never a link: a key from this fixed
// list, kept in its own column (support_messages.action), and the app maps the key to its own route
// (app/src/lib/support-actions.ts SUPPORT_ACTIONS; app/tests/support-actions.test.ts fails on drift). The AI may only
// pick a key from here (support-ai.mjs SCHEMA), staff the same in the panel's reply form. An older app ignores the
// field and reads the text, which still says the way.

/** key → the button's text (the app's own label is the same) and what it is for, for the AI's prompt. */
export const SUPPORT_ACTIONS = {
  agency_apply: { label: 'Ajans başvurusu yap', when: 'kendi ajansını açmak, kurmak, ajans başvurusu yapmak' },
  become_host: { label: 'Yayıncı ol', when: 'yayıncı olmak, var olan bir ajansa davet koduyla katılmak' },
  family: { label: 'Ailem', when: 'aile kurmak, aileye katılmak, aileden ayrılmak' },
  room_create: { label: 'Oda oluştur', when: 'kendi odasını açmak, oda oluşturmak' },
  wallet: { label: 'Jeton yükle', when: 'jeton yüklemek, jeton ve elmas hareketlerine bakmak' },
  income: { label: 'Gelir', when: 'elması jetona çevirmek, para çekmek, kilitli elmas' },
  vip: { label: 'VIP', when: 'VIP almak ya da VIP ayrıcalıklarına bakmak' },
  verify: { label: 'Kimlik Doğrulamam', when: 'yüz ya da kimlik doğrulaması' },
  store: { label: 'Çarşı', when: 'çerçeve, giriş efekti gibi ürün satın almak' },
  bag: { label: 'Çantam', when: 'aldığı ürünü takmak ya da çıkarmak' },
  tasks: { label: 'Jeton Kazan', when: 'günlük görevler ve ödülleri' },
  invite: { label: 'Arkadaşını Getir', when: 'davet kodu, arkadaşının kodunu yazmak' },
  settings: { label: 'Ayarlar', when: 'bildirimler, engellenenler, çıkış, hesap silme, güncelleme' },
};

export const ACTION_KEYS = Object.keys(SUPPORT_ACTIONS);

/** A key from the list, or null for none (null, undefined, ''). Anything else is a mistake: undefined. */
export function actionOf(v) {
  if (v === null || v === undefined || v === '') return null;
  return typeof v === 'string' && Object.hasOwn(SUPPORT_ACTIONS, v) ? v : undefined;
}

/** The list as the panel's reply form offers it. */
export const actionList = () => ACTION_KEYS.map((key) => ({ key, label: SUPPORT_ACTIONS[key].label }));
