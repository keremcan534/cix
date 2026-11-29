// What a Rütbe purchase will do, shown before it (the owners' Rütbe şartnamesi §30; tests/rank-offer.test.ts): the
// Rütbe now and its days left, the tier and package bought, the cost, how long it will run, and the rights it opens.
// The policy is the one the server keeps (server/api/economy.mjs): the same tier again extends it; a higher tier starts
// now and runs alongside the lower one, whose days keep running (nothing is credited back); a lower tier over a higher
// one isn't sold. The server decides the price at the purchase; this only explains it.

export type RankOfferKind = 'buy' | 'renew' | 'upgrade' | 'lower';
export type RankOffer = { kind: RankOfferKind; lines: string[] };

const fmt = (n: number) => n.toLocaleString('tr-TR');
/** At most this many rights by name; the rest as "+N". */
const NAMED = 4;

/**
 * `current`: my tier now (0: none) with its name and days left; `target`: the tier bought with its name; `plan`: the
 * package; `opens`: the rights the target tier has that mine doesn't (built ones, by name).
 */
export function rankOffer({
  current,
  target,
  plan,
  opens,
}: {
  current: { tier: number; name: string | null; daysLeft: number };
  target: { tier: number; name: string };
  plan: { days: number; price: number };
  opens: string[];
}): RankOffer {
  const kind: RankOfferKind = !current.tier ? 'buy' : current.tier === target.tier ? 'renew' : current.tier < target.tier ? 'upgrade' : 'lower';
  const now = current.tier ? `Şu an: ${current.name ?? 'Rütbe'} · ${current.daysLeft} gün kaldı` : 'Şu an rütben yok';
  const lines = [now, `Alınacak: ${target.name} · ${plan.days} gün`, `Ücret: 🪙 ${fmt(plan.price)}`];
  if (kind === 'lower') return { kind, lines: [now, `${target.name}, ${current.name ?? 'daha yüksek'} rütben bitince alınabilir.`] };
  if (kind === 'renew') lines.push(`Yeni süre: ${current.daysLeft + plan.days} gün (${current.daysLeft} + ${plan.days})`);
  else lines.push(`Bitiş: ${plan.days} gün sonra; haklar hemen açılır`);
  if (kind === 'upgrade') lines.push(`${current.name ?? 'Şimdiki'} rütbenin kalan ${current.daysLeft} günü ${target.name} ile aynı anda işler; kalan süre mahsup edilmez.`);
  if (kind !== 'renew' && opens.length) {
    const more = opens.length - NAMED;
    lines.push(`Açılacak: ${opens.slice(0, NAMED).join(', ')}${more > 0 ? ` ve ${more} hak daha` : ''}`);
  }
  return { kind, lines };
}

/** The rights `target` opens that `tier` doesn't have (built ones; by their place's tier). */
export const rightsOpened = (rights: readonly { name: string; level: number; soon?: boolean }[], tier: number, target: number) =>
  rights.filter((r) => !r.soon && r.level <= target && r.level > tier).map((r) => r.name);
