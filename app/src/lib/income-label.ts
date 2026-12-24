import type { EarningSource } from '@/store';

/** What the store's (the demo's) earning sources are called on the income screens. */
export const INCOME_LABEL: Record<EarningSource, string> = {
  Hediye: 'Oda Hediyeleri Geliri',
  Arama: 'Arama Geliri',
  'Cazibe bonusu': 'Yankı Bonusu',
  Görev: 'Görev Ödülü',
  'Ajans bonusu': 'Ajans bonusu',
  'Oda sahibi bonusu': 'Oda sahibi bonusu',
  'Aile bonusu': 'Aile bonusu',
  'Arama bonusu': 'Arama bonusu',
};
