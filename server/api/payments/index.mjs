// The payment providers this server has (payments/provider.mjs is the interface). A new provider: its module here
// and in PROVIDERS (docs/ODEME_SAGLAYICI_REHBERI.md).
//
// Which one may take payments here (usableProvider):
//   - registered: in PROVIDERS. The mock only on a server that runs on play money and with STORE_MOCK not 0.
//   - configured: its keys are set (configured()).
//   - allowed here: a sandbox (test money) provider only on a play-money server, since one test coin makes every
//     cash-out on a database unpayable (wallet.mjs everHadPlayMoney); a real-money one only when its name is in
//     STORE_PROVIDERS_APPROVED (.env, comma separated): the owners' decision once the provider has approved the
//     account and the contract, never a panel switch.
//   - not switched off in the panel (store settings providersOff).
import { env } from '../core.mjs';
import { PLAY_MONEY } from '../wallet.mjs';
import { assertProvider } from './provider.mjs';
import { mockProvider } from './mock.mjs';

const MOCK = PLAY_MONEY && env.STORE_MOCK !== '0';
/** The providers of this server, by name. */
export const PROVIDERS = new Map([...(MOCK ? [mockProvider] : [])].map((p) => [assertProvider(p).name, p]));
const APPROVED = new Set(
  String(env.STORE_PROVIDERS_APPROVED ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
);

/** Why `p` can't take payments here, or null when it can. */
function blockedWhy(p, settings) {
  if (!p.configured()) return 'not_configured';
  if (p.sandbox && !PLAY_MONEY) return 'sandbox_on_real_server';
  if (!p.sandbox && !APPROVED.has(p.name)) return 'not_approved';
  if (settings.providersOff.includes(p.name)) return 'switched_off';
  return null;
}

/** The provider named `name` when it may take payments now, else null. */
export function usableProvider(name, settings) {
  const p = PROVIDERS.get(name);
  return p && !blockedWhy(p, settings) ? p : null;
}

/** A provider by name whatever its state (webhooks, refunds and status checks of orders it already has). */
export const providerNamed = (name) => PROVIDERS.get(name) ?? null;

/** Every provider here with its state, for the panel. */
export function providerStates(settings) {
  return [...PROVIDERS.values()].map((p) => {
    const why = blockedWhy(p, settings);
    return { name: p.name, label: p.label, sandbox: p.sandbox, configured: p.configured(), approved: p.sandbox ? PLAY_MONEY : APPROVED.has(p.name), switchedOff: settings.providersOff.includes(p.name), usable: !why, blockedWhy: why, active: settings.provider === p.name };
  });
}
