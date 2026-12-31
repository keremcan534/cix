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

let marked = false;
/** The server keeps a mark on banned phones (GET /api/config `mark`, docs/BANLI_TELEFON.md) and wants this phone's token. */
export const setMarkWanted = (on: boolean) => void (marked = on);
export const markWanted = () => marked;

/** A DRM id as the module hashes it, or undefined. */
export const cleanDrmId = (raw: unknown) => (typeof raw === 'string' && /^[0-9a-f]{64}$/.test(raw) ? raw : undefined);
/** Apple's token as the server takes it (base64, one line), or undefined. */
export const cleanMarkToken = (raw: unknown) => (typeof raw === 'string' && /^[A-Za-z0-9+/=]{20,10000}$/.test(raw) ? raw : undefined);

/** Google counts each token and a kept one lasts it 14 days, so an app start brings a new one once a week. */
export const PROOF_EVERY_MS = 7 * 86_400_000;
/** An app start brings the phone's token: on an iPhone each time, on Android a week after the last (or a wrong clock). */
export const proofDue = (platform: string, last: number, now = Date.now()) => platform === 'ios' || !(last > 0) || now - last >= PROOF_EVERY_MS || last > now;
