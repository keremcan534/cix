// Coins the staff got through the Coins Bank to show the app, before Tanıtım jetonu (jeton.mjs POST /api/admin/jeton/promo,
// 24 Dec 2026): a bank_sale whose booking went back as a treat (`jeton-satis-<id>-ikram`, migrations 300 and 326).
// Nobody paid, so it is Tanıtım jetonu everywhere: on its list and in the free coins' cost, never a sale or a purchase.
/** SQL, true for a treat; `t`: the coin_transfers row's alias. */
export const treatSale = (t) => `(${t}.kind = 'bank_sale' AND EXISTS (SELECT 1 FROM finance_outbox tr WHERE tr.key = 'jeton-satis-' || ${t}.id || '-ikram'))`;
