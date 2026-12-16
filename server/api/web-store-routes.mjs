// Web mağazası, the buyer's side (docs/WEB_MAGAZA.md): sign-in with a code sent into the app, the catalog, orders,
// their payment pages, history and receipts, and the providers' webhooks. The money core is web-store.mjs; the
// pages are web-store-pages.mjs.
//
//   GET  /api/store/catalog?lang=                      → { store, packages, custom, legal, company, texts }   (public)
//   POST /api/store/login/start  { publicNo, lang? }   → { challenge, expiresAt, account }   a code goes into the app
//   POST /api/store/login/verify { challenge, code }   → { account }   sets the store session cookie (sc_store)
//   POST /api/store/logout                              → { ok }
//   GET  /api/store/me                                  → { account, limits, store }
//   POST /api/store/orders { package, priceKurus, currency, coins, bonusCoins, idem, publicNo, consent, lang }
//                                                       → { order, checkoutUrl, replay }   package 'custom': the coins
//                                                         typed on Daha fazla satın al, with the quote the page showed
//   GET  /api/store/order?no=                           → { order }   asks the provider when it's still pending
//   GET  /api/store/orders?before=                      → { orders, next }
//   GET  /api/store/receipt?no=                         → { receipt }
//   POST /api/store/webhook/<provider>                  → { ok, results }   signed by the provider
//   GET  /api/store/mock/payment?id=                    → { payment, order }   (test servers: the mock's page)
//   POST /api/store/mock/settle { id, outcome, … }      → { event }          (test servers: the mock's buttons)
//
// The store session is its own: a 'store' scope session (core.mjs newSession, 7 days) in an HttpOnly cookie, which no
// app route accepts (core.mjs auth), listed in the app's Cihazlarım as "Web mağazası" so the person can close it.
// Every POST must carry X-Store-Request: 1 (a header a page on another site can't send without our CORS allowing it)
// and, when the browser says where it comes from, come from this site: no other site can order or sign in for you.
import crypto from 'node:crypto';
import { HttpError, allow, clientIp, db, env, liveBan, newSession, publicNoOf, readJson, readRaw, sha, STORE_SESSION_DAYS } from './core.mjs';
import { notify } from './push.mjs';
import { WebhookError } from './payments/provider.mjs';
import { PROVIDERS, providerNamed } from './payments/index.mjs';
import { ORDER_NO, maskName, money } from './web-store-rules.mjs';
import { activePackages, checkOrder, createOrder, customView, orderView, packageView, processWebhook, refuse, roomLeft, storeBase, storeSettings, storeState } from './web-store.mjs';

export const STORE_COOKIE = 'sc_store';
export const STORE_WEBHOOK_PATH = '/api/store/webhook/';
const CODE_MIN = 10;
const CODE_TRIES = 5;
/** Codes one account may be sent in an hour, and one address may ask for. */
const CODES_PER_USER = Number(env.STORE_CODES_PER_HOUR ?? 5);
const CODES_PER_IP = Number(env.STORE_CODES_PER_IP_HOUR ?? 20);
const WEBHOOK_MAX = 64 * 1024;
/** Order requests one account may send a minute (a double tap is one order anyway: its idempotency key). */
const RATE_ORDERS = Number(env.RATE_STORE_ORDERS ?? 10);
/** Sign-in codes one address may ask for a minute (twice as many tries at a code). */
const RATE_LOGIN = Number(env.RATE_STORE_LOGIN ?? 10);

// --- The browser's side: cookies and where a request comes from ----------------------------------------------
export function cookieOf(req, name) {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

/** Whether the store is reached over https (directly, or through Caddy). */
const secure = (req) => storeBase(req).startsWith('https://') || req.headers['x-forwarded-proto'] === 'https';

/**
 * The session cookie's header value: for this whole site, or only the store's path through the website's proxy
 * (/magaza, req.storeRoot). Also set by the app's link (web-store-app.mjs).
 */
export const storeCookie = (req, value, maxAge) => `${STORE_COOKIE}=${value}; Path=${req.storeRoot ?? '/'}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure(req) ? '; Secure' : ''}`;

function setCookie(req, value, maxAge) {
  req.storeRes?.setHeader('Set-Cookie', storeCookie(req, value, maxAge));
}

/**
 * A POST the store's own pages sent: the header no other site can send, and our own address when the browser names
 * one: this host, or the store's public address (STORE_PUBLIC_URL's https://similarclub.online), whose proxy passes
 * the call on to this host.
 */
export function samePage(req) {
  if (req.headers['x-store-request'] !== '1') throw refuse(403, 'bad_origin', 'İstek bu sayfadan gelmedi; mağazayı yeniden aç');
  if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) throw refuse(403, 'bad_origin', 'İstek bu sayfadan gelmedi; mağazayı yeniden aç');
  const origin = req.headers.origin;
  if (origin && origin !== 'null') {
    let host = '';
    try {
      host = new URL(origin).host;
    } catch {
      // Not an address: refused below.
    }
    if (!host || (host !== req.headers.host && origin !== storeBase(req))) throw refuse(403, 'bad_origin', 'İstek bu sayfadan gelmedi; mağazayı yeniden aç');
  }
}

/** The account signed in to the store, or null. Banned or deleted: none (and the session goes). */
export async function storeUserOrNull(req) {
  const token = cookieOf(req, STORE_COOKIE);
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) return null;
  const hash = sha(token);
  const r = await db.query(
    `SELECT u.*, s.last_seen_at AS session_seen, s.created_at AS session_created FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.scope = 'store' AND s.expires_at > now() AND u.deleted_at IS NULL`,
    [hash],
  );
  const u = r.rows[0];
  if (!u) return null;
  u.session_hash = hash;
  if (await liveBan(db, u.id, [])) {
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [hash]);
    return null;
  }
  if (Date.now() - new Date(u.session_seen).getTime() > 5 * 60_000) db.query('UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1', [hash]).catch(() => {});
  return u;
}

export async function storeUser(req) {
  const u = await storeUserOrNull(req);
  if (!u) throw refuse(401, 'login_required', 'Önce SimilarClub hesabınla giriş yap');
  return u;
}

/** What the store shows of the signed-in account: who they are, so they can see the coins go to the right one. */
export const accountView = (u) => ({
  publicNo: publicNoOf(u),
  name: u.name,
  username: u.username ?? null,
  avatarUrl: u.avatar_url ?? null,
  verified: !!u.verified_avatar && u.verified_avatar === u.avatar_url,
});

/** The account a typed number names: its 8-digit ID or a special ID it holds now (never an old room code). */
async function accountByNo(v) {
  const s = typeof v === 'string' || typeof v === 'number' ? String(v).replace(/^\s*ID\s*/i, '').replace(/[\s-]/g, '') : '';
  if (!/^\d{3,8}$/.test(s)) return null;
  if (s.length === 8) return (await db.query('SELECT * FROM users WHERE public_no = $1 AND deleted_at IS NULL', [s])).rows[0] ?? null;
  const r = await db.query(
    `SELECT u.* FROM entitlements e JOIN users u ON u.id = e.user_id
      WHERE e.kind = 'specialId' AND e.sku = $1 AND e.revoked_at IS NULL AND e.starts_at <= now() AND (e.ends_at IS NULL OR e.ends_at > now()) AND u.deleted_at IS NULL
      LIMIT 1`,
    [`id-${s.replace(/^0+(?=\d)/, '')}`],
  );
  return r.rows[0] ?? null;
}

/** The store's public state, for every page. */
export function storePublic(s, req) {
  const st = storeState(s, req);
  return { open: st.open, reason: st.reason, sandbox: st.open ? st.sandbox : null, provider: st.open ? st.provider.label : null };
}

const codeHash = (challenge, code) => sha(`store-login:${challenge}:${code}`);

/** A personal SimilarClub notice (Mesajlar › Similar Ekibi), once per ref; its id. Never throws. */
async function notice(target, ref, title, body, pushBody) {
  try {
    const r = await db.query(
      `INSERT INTO team_notices (kind, title, body, target, ref) VALUES ('notice', $1, $2, $3, $4)
       ON CONFLICT (target, ref) WHERE ref IS NOT NULL DO NOTHING RETURNING id`,
      [title, body, target, ref],
    );
    if (r.rowCount) notify([target], { title: 'SimilarClub', body: pushBody, data: { type: 'team' } });
    return r.rows[0]?.id ?? null;
  } catch (e) {
    console.error('store notice', e?.message ?? e);
    return null;
  }
}

/** Blanks the text of login-code notices whose code can't be used any more (used, run out). */
export async function blankUsedCodes() {
  await db.query(
    `UPDATE team_notices n SET body = 'Bu giriş kodu artık geçersiz.'
       FROM store_login_codes c
      WHERE c.notice_id = n.id AND n.body <> 'Bu giriş kodu artık geçersiz.' AND (c.used_at IS NOT NULL OR c.expires_at < now() OR c.tries >= $1)`,
    [CODE_TRIES],
  );
}

// --- The receipt ------------------------------------------------------------------------------------------------
async function receiptOf(o, u, s) {
  const ledger = (await db.query("SELECT id, created_at FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2", [o.user_id, `web:${o.id}`])).rows[0];
  return {
    ...orderView(o),
    account: accountView(u),
    transaction: o.payment_id ?? null,
    ledgerId: ledger ? String(ledger.id) : null,
    priceText: money(Number(o.price_kurus), o.currency, o.lang),
    company: s.company,
    issuedAt: new Date().toISOString(),
    note:
      'Bu belge SimilarClub hesabına yapılan jeton yüklemesinin dökümüdür; fatura yerine geçmez. Fatura, yasal gereklilikler tamamlandığında ayrıca düzenlenir.',
  };
}

// --- Routes -----------------------------------------------------------------------------------------------------
export const storeRoutes = {
  async 'GET /api/store/catalog'(req, url) {
    const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'tr';
    const { s } = await storeSettings();
    const off = env.STORE_DISABLED === '1';
    return {
      store: storePublic(s, req),
      packages: off ? [] : (await activePackages()).filter((p) => Number(p.price_kurus) <= s.limits.orderMaxKurus).map((p) => packageView(p, lang)),
      // "Daha fazla satın al": the rate and the amounts it takes (null when off); the server prices every order again.
      custom: off ? null : customView(s),
      legal: { version: s.legal.version, approved: s.legal.approved },
      company: s.company,
      texts: { providerName: s.texts.providerName, paymentNote: lang === 'en' ? s.texts.paymentNoteEn : s.texts.paymentNoteTr, bankNote: lang === 'en' ? s.texts.bankNoteEn : s.texts.bankNoteTr },
      whatsapp: s.whatsapp.links && s.whatsapp.number ? { number: s.whatsapp.number } : null,
      minAge: s.minAge,
    };
  },

  async 'POST /api/store/login/start'(req) {
    samePage(req);
    if (env.STORE_DISABLED === '1') throw refuse(503, 'store_closed', 'Web mağazası şu an kapalı');
    const ip = clientIp(req);
    if (!allow(`store-login:${ip}`, RATE_LOGIN)) throw refuse(429, 'slow_down', 'Çok fazla deneme; bir dakika sonra tekrar dene');
    const b = await readJson(req, 2_000);
    const u = await accountByNo(b.publicNo);
    if (!u) throw refuse(404, 'no_account', 'Bu numarayla bir SimilarClub hesabı bulunamadı. Numaranı uygulamada Ben sayfasındaki ID’den kontrol et.');
    if (await liveBan(db, u.id, [])) throw refuse(403, 'account_banned', 'Bu hesap kısıtlı olduğu için mağazaya giriş yapılamıyor');
    const n = (
      await db.query(
        `SELECT count(*) FILTER (WHERE user_id = $1) AS mine, count(*) FILTER (WHERE ip = $2) AS here
           FROM store_login_codes WHERE created_at > now() - interval '1 hour' AND (user_id = $1 OR ip = $2)`,
        [u.id, ip],
      )
    ).rows[0];
    if (Number(n.mine) >= CODES_PER_USER) throw refuse(429, 'too_many_codes', 'Bu hesaba son bir saatte çok fazla kod gönderildi; biraz sonra tekrar dene');
    if (Number(n.here) >= CODES_PER_IP) throw refuse(429, 'too_many_codes', 'Bu bağlantıdan çok fazla kod istendi; biraz sonra tekrar dene');
    const challenge = crypto.randomBytes(24).toString('base64url');
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const row = (
      await db.query(`INSERT INTO store_login_codes (user_id, challenge, code_hash, ip, expires_at) VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5)) RETURNING id, expires_at`, [
        u.id,
        challenge,
        codeHash(challenge, code),
        ip,
        CODE_MIN,
      ])
    ).rows[0];
    const id = await notice(
      u.id,
      `store-login:${challenge}`,
      'Web mağazası giriş kodu',
      `Web mağazası giriş kodun: ${code}\n\nKod ${CODE_MIN} dakika geçerli. Kodu kimseyle paylaşma: SimilarClub çalışanları bu kodu asla istemez. Giriş yapmaya çalışan sen değilsen bu mesajı dikkate alma; hesabına bir şey olmaz.`,
      'Web mağazası giriş kodun Mesajlar › Similar Ekibi’nde',
    );
    if (id) await db.query('UPDATE store_login_codes SET notice_id = $2 WHERE id = $1', [row.id, id]);
    return { challenge, expiresAt: row.expires_at, account: { publicNo: publicNoOf(u), name: maskName(u.name), avatarUrl: u.avatar_url ?? null } };
  },

  async 'POST /api/store/login/verify'(req) {
    samePage(req);
    const ip = clientIp(req);
    if (!allow(`store-verify:${ip}`, RATE_LOGIN * 2)) throw refuse(429, 'slow_down', 'Çok fazla deneme; bir dakika sonra tekrar dene');
    const b = await readJson(req, 2_000);
    if (typeof b.challenge !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(b.challenge)) throw new HttpError(400, 'Geçersiz istek');
    const code = typeof b.code === 'string' ? b.code.replace(/\s/g, '') : '';
    // One attempt at a time per challenge: the try is counted before the code is compared.
    const r = (
      await db.query(
        `UPDATE store_login_codes SET tries = tries + 1 WHERE challenge = $1 AND used_at IS NULL AND expires_at > now() AND tries < $2 RETURNING *`,
        [b.challenge, CODE_TRIES],
      )
    ).rows[0];
    if (!r) throw refuse(410, 'code_expired', 'Kodun süresi doldu ya da çok fazla yanlış denendi; yeni kod iste');
    const ok = /^\d{6}$/.test(code) && crypto.timingSafeEqual(Buffer.from(codeHash(b.challenge, code)), Buffer.from(r.code_hash));
    if (!ok) {
      if (r.tries >= CODE_TRIES) void blankUsedCodes().catch(() => {});
      throw refuse(401, 'wrong_code', 'Kod yanlış; uygulamadaki mesajı kontrol et', { triesLeft: Math.max(0, CODE_TRIES - r.tries) });
    }
    const used = await db.query('UPDATE store_login_codes SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id', [r.id]);
    if (!used.rowCount) throw refuse(410, 'code_expired', 'Bu kod zaten kullanıldı; yeni kod iste');
    const u = (await db.query('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL', [r.user_id])).rows[0];
    if (!u) throw refuse(404, 'no_account', 'Bu hesap artık yok');
    if (await liveBan(db, u.id, [])) throw refuse(403, 'account_banned', 'Bu hesap kısıtlı olduğu için mağazaya giriş yapılamıyor');
    const token = await newSession(u.id, 'Web mağazası', { scope: 'store' });
    setCookie(req, token, STORE_SESSION_DAYS * 86_400);
    void blankUsedCodes().catch(() => {});
    void notice(
      u.id,
      `store-login-ok:${b.challenge}`,
      'Web mağazasına giriş yapıldı',
      'Hesabınla web mağazasına giriş yapıldı. Bu sen değilsen Ayarlar › Cihazlarım’dan “Web mağazası” oturumunu kapat ve destekle iletişime geç.',
      'Hesabınla web mağazasına giriş yapıldı',
    );
    return { account: accountView(u) };
  },

  async 'POST /api/store/logout'(req) {
    samePage(req);
    const token = cookieOf(req, STORE_COOKIE);
    if (/^[A-Za-z0-9_-]{20,200}$/.test(token)) await db.query("DELETE FROM sessions WHERE token_hash = $1 AND scope = 'store'", [sha(token)]);
    setCookie(req, '', 0);
    return { ok: true };
  },

  async 'GET /api/store/me'(req) {
    const u = await storeUser(req);
    const { s } = await storeSettings();
    return { account: accountView(u), limits: await roomLeft(s, u), store: storePublic(s, req), needsBirthDate: s.requireBirthDate && !u.birth_date };
  },

  async 'POST /api/store/orders'(req) {
    samePage(req);
    const u = await storeUser(req);
    if (!allow(`store-order:${u.id}`, RATE_ORDERS)) throw refuse(429, 'slow_down', 'Çok hızlı; birkaç saniye sonra tekrar dene');
    const b = await readJson(req, 4_000);
    return createOrder(u, b, { req, ip: clientIp(req), userAgent: String(req.headers['user-agent'] ?? '').slice(0, 200) });
  },

  async 'GET /api/store/order'(req, url) {
    const u = await storeUser(req);
    const no = url.searchParams.get('no') ?? '';
    if (!ORDER_NO.test(no)) throw new HttpError(400, 'Geçersiz sipariş numarası');
    let o = (await db.query('SELECT * FROM store_orders WHERE order_no = $1 AND user_id = $2', [no, u.id])).rows[0];
    if (!o) throw new HttpError(404, 'Sipariş bulunamadı');
    // Back from the payment page: the provider is asked (server to server), at most every 5 seconds an order. The
    // browser's arrival itself proves nothing.
    if ((o.status === 'pending' || o.status === 'created') && o.provider_ref && (!o.checked_at || Date.now() - new Date(o.checked_at).getTime() > 5_000) && allow(`store-check:${u.id}`, 30)) {
      await checkOrder(o, 'verify');
      o = (await db.query('SELECT * FROM store_orders WHERE id = $1', [o.id])).rows[0];
    }
    return { order: orderView(o) };
  },

  async 'GET /api/store/orders'(req, url) {
    const u = await storeUser(req);
    const before = url.searchParams.get('before');
    const b = before && /^\d{1,18}$/.test(before) ? before : null;
    // Orders that never reached a payment page aren't history.
    const r = await db.query(
      `SELECT * FROM store_orders WHERE user_id = $1 AND ($2::bigint IS NULL OR id < $2) AND NOT (status = 'failed' AND fail_reason = 'checkout_failed')
        ORDER BY id DESC LIMIT 21`,
      [u.id, b],
    );
    const rows = r.rows.slice(0, 20);
    return { orders: rows.map(orderView), next: r.rows.length > 20 ? String(rows.at(-1).id) : null };
  },

  async 'GET /api/store/receipt'(req, url) {
    const u = await storeUser(req);
    const no = url.searchParams.get('no') ?? '';
    if (!ORDER_NO.test(no)) throw new HttpError(400, 'Geçersiz sipariş numarası');
    const o = (await db.query('SELECT * FROM store_orders WHERE order_no = $1 AND user_id = $2', [no, u.id])).rows[0];
    if (!o) throw new HttpError(404, 'Sipariş bulunamadı');
    if (!['credited', 'refunded', 'chargeback'].includes(o.status)) throw refuse(409, 'no_receipt', 'Makbuz, jetonlar yüklendikten sonra hazırlanır');
    const { s } = await storeSettings();
    return { receipt: await receiptOf(o, u, s) };
  },

  // --- The mock provider's page (test servers only) ------------------------------------------------------------
  async 'GET /api/store/mock/payment'(req, url) {
    const mock = PROVIDERS.get('mock');
    if (!mock) throw new HttpError(404, 'Bulunamadı');
    const u = await storeUser(req);
    const id = url.searchParams.get('id') ?? '';
    const o = (await db.query("SELECT * FROM store_orders WHERE provider = 'mock' AND provider_ref = $1 AND user_id = $2", [id, u.id])).rows[0];
    if (!o) throw new HttpError(404, 'Ödeme bulunamadı');
    const p = await mock.payment(id);
    return { payment: { id, status: p.status, amountKurus: Number(p.amount_kurus), currency: p.currency }, order: orderView(o) };
  },

  async 'POST /api/store/mock/settle'(req) {
    const mock = PROVIDERS.get('mock');
    if (!mock) throw new HttpError(404, 'Bulunamadı');
    samePage(req);
    const u = await storeUser(req);
    const b = await readJson(req, 2_000);
    const o = (await db.query("SELECT * FROM store_orders WHERE provider = 'mock' AND provider_ref = $1 AND user_id = $2", [String(b.id ?? ''), u.id])).rows[0];
    if (!o) throw new HttpError(404, 'Ödeme bulunamadı');
    if (!['paid', 'failed', 'pending', 'refund', 'chargeback'].includes(b.outcome)) throw new HttpError(400, 'Geçersiz sonuç');
    const n = (v, min, max) => (Number.isSafeInteger(v) && v >= min && v <= max ? v : undefined);
    const event = await mock.settle(o.provider_ref, {
      outcome: b.outcome,
      webhook: ['now', 'late', 'none'].includes(b.webhook) ? b.webhook : 'now',
      copies: n(b.copies, 1, 100) ?? 1,
      variants: n(b.variants, 1, 5) ?? 1,
      delayMs: n(b.delayMs, 0, 120_000) ?? 30_000,
      amountKurus: n(b.amountKurus, 1, 1e9),
      cardCountry: typeof b.cardCountry === 'string' && /^[A-Z]{2}$/.test(b.cardCountry) ? b.cardCountry : undefined,
    });
    return { event };
  },
};

/** POST /api/store/webhook/<provider>: the provider's servers, signed. A bad signature is refused and kept on record. */
export async function storeWebhook(req, url) {
  const name = url.pathname.slice(STORE_WEBHOOK_PATH.length);
  if (!/^[a-z0-9_-]{2,30}$/.test(name) || !providerNamed(name)) throw new HttpError(404, 'Bulunamadı');
  const raw = await readRaw(req, WEBHOOK_MAX);
  const payloadSha = sha(raw);
  try {
    const results = await processWebhook(name, raw, req.headers, payloadSha);
    return { ok: true, results };
  } catch (e) {
    if (e instanceof WebhookError) {
      // On record for the panel (a burst is an alert), at most 60 a minute per provider so a flood can't fill the table.
      if (allow(`store-hook-rejected:${name}`, 60))
        await db
          .query("INSERT INTO store_webhook_events (provider, event_id, signature_ok, outcome, payload_sha, error, ip) VALUES ($1, NULL, false, 'rejected', $2, $3, $4)", [name, payloadSha, `${e.code}: ${e.message}`.slice(0, 500), clientIp(req)])
          .catch((x) => console.error('store webhook log', x.message));
      throw new HttpError(401, 'İmza doğrulanamadı');
    }
    throw e;
  }
}
