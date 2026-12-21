// Emülatör engeli, the pure part (lib/device-check runs it on the phone; tests/device-check.test.ts). The phone only
// reports what it sees; the server (server/api/device-env.mjs) decides which signs refuse a sign-in, so a sign that
// turns out to show on real phones can be dropped there without a new build.

/** Every sign code a phone may report. Anything else from the native side is dropped. */
export const SIGNS = ['qemu', 'hardware', 'build', 'files', 'packages', 'pc_games', 'not_device', 'ios_simulator', 'x86', 'no_sensors'] as const;
export type Sign = (typeof SIGNS)[number];

/** The native module's answer as known codes, each once, in SIGNS order; [] for anything malformed. */
export function cleanSigns(raw: unknown): Sign[] {
  if (!Array.isArray(raw)) return [];
  const got = new Set(raw.filter((x): x is string => typeof x === 'string'));
  return SIGNS.filter((s) => got.has(s));
}

/** A ten-minute step of the phone's clock: sent with the token, so a wrong clock never breaks the nonce. */
export const integrityStep = (now = Date.now()) => Math.floor(now / 600_000);

/** What the nonce is the SHA-256 of (base64url, no padding): the install and the step (server/api/device-env.mjs). */
export const nonceSource = (installId: string, step: number) => `similarclub-signin:${installId}:${step}`;

export type IntegrityField = { token: string; step: number } | { error: string; step: number };

/** The native answer as the sign-in's `integrity` field; a token that can't be real becomes an error. */
export function integrityField(raw: unknown, step: number): IntegrityField {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  if (typeof r.token === 'string' && r.token.length >= 20 && r.token.length <= 20_000) return { token: r.token, step };
  const error = typeof r.error === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(r.error) ? r.error : 'failed';
  return { error, step };
}

let wanted = false;
/** The server asks for a Play Integrity token at sign-in (lib/remote-control, from GET /api/config `integrity`). */
export const setIntegrityWanted = (on: boolean) => void (wanted = on);
export const integrityWanted = () => wanted;
