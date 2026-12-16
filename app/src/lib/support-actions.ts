// Destek yanıtındaki düğme (server/api/support-actions.mjs, owners 16 Dec 2026): an answer may carry one key from a
// fixed list, and the app opens its own screen for it. Never a link from the server: a key the app doesn't know shows
// no button. The keys and labels match the server's (server/api/test/support-actions.test.mjs reads this file).
import type { Href } from 'expo-router';

export const SUPPORT_ACTIONS = {
  agency_apply: { label: 'Ajans başvurusu yap', href: '/ajans?basvuru=1' },
  become_host: { label: 'Yayıncı ol', href: '/ajans' },
  family: { label: 'Ailem', href: '/aile' },
  room_create: { label: 'Oda oluştur', href: '/oda/yeni' },
  wallet: { label: 'Jeton yükle', href: '/cuzdan' },
  income: { label: 'Gelir', href: '/gelir' },
  vip: { label: 'VIP', href: '/vip' },
  verify: { label: 'Kimlik Doğrulamam', href: '/kimlik-dogrulama' },
  store: { label: 'Çarşı', href: '/magaza' },
  bag: { label: 'Çantam', href: '/canta' },
  tasks: { label: 'Jeton Kazan', href: '/gorevler' },
  invite: { label: 'Arkadaşını Getir', href: '/davet' },
  settings: { label: 'Ayarlar', href: '/ayarlar' },
} as const satisfies Record<string, { label: string; href: string }>;

export type SupportAction = keyof typeof SUPPORT_ACTIONS;

/** The key when this app knows it, else undefined (a newer server's key, a malformed answer). */
export function supportActionOf(v: unknown): SupportAction | undefined {
  return typeof v === 'string' && Object.hasOwn(SUPPORT_ACTIONS, v) ? (v as SupportAction) : undefined;
}

export const supportActionHref = (a: SupportAction) => SUPPORT_ACTIONS[a].href as Href;
