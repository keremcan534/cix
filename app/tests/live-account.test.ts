/// <reference types="node" />
// Another account on the same phone (app-screens#5, #6): push registers again for whoever signs in next (an ended
// session, a sign-out or a deleted account left it registered once per app run), and Cüzdan's rows, Gelir's balance
// and locks and Para çek's requests never show the last account's, not even when the new account's read fails or the
// old one's answer arrives late. lib/live itself is a stand-in whose account the test switches; lib/api is the real
// one against a fake server (tests/api-stub-hooks.mjs, tests/live-stub-hooks.mjs).
import { register } from 'node:module';
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

register('./api-stub-hooks.mjs', import.meta.url);
register('./live-stub-hooks.mjs', import.meta.url, {
  data: ['expo-router', 'react-native', 'expo-notifications', '@/lib/live', '@/data/mock', '@/lib/live/catalog-live'],
});
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

type Seen = { method: string; path: string; body: Record<string, unknown> | undefined };
type Reply = { status?: number; body?: unknown } | Promise<{ status?: number; body?: unknown }>;
type FakeNotifications = { token: string; listeners: number; tapped?: unknown };
type Live = { id: string | null; switchTo: (id: string | null) => void };

const { createElement } = await import('react');
// react-dom has no type package here: loaded by name, with the one function this file uses.
const serverRenderer = 'react-dom/server';
const { renderToString } = (await import(serverRenderer)) as { renderToString: (el: ReturnType<typeof createElement>) => string };

let seen: Seen[] = [];
let route: (s: Seen) => Reply = () => ({ body: {} });
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const s: Seen = { method: init?.method ?? 'GET', path: new URL(String(input)).pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined };
  seen.push(s);
  const r = await route(s);
  return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
}) as typeof fetch;

const push = await import('@/lib/push');
const earnings = await import('@/lib/live/earnings');
const withdraw = await import('@/lib/live/withdraw');
const live = (globalThis as unknown as { __live: Live }).__live;
// The expo-notifications stand-in keeps its state here (made before push.ts first loads it).
const notifications = ((globalThis as unknown as { __notifications?: FakeNotifications }).__notifications ??= { token: 'fcm-token-1', listeners: 0 });

beforeEach(() => {
  seen = [];
  route = () => ({ body: {} });
  live.switchTo('A');
});

/** What a screen would show right now (the hooks' snapshots; nothing is read). */
function screens() {
  let out: { ledger: { status: string; rows: unknown[] }; earnings: { status: string; diamonds: number; locks: unknown[] }; withdraw: { list: unknown[]; withdrawable: number } } | null = null;
  function Probe() {
    const ledger = earnings.useLiveLedger(false);
    const e = earnings.useLiveEarnings();
    const w = withdraw.useServerWithdrawals();
    out = { ledger: { status: ledger.status, rows: ledger.rows }, earnings: { status: e.status, diamonds: e.diamonds, locks: e.locks }, withdraw: { list: w.list, withdrawable: w.withdrawable } };
    return null;
  }
  renderToString(createElement(Probe));
  return out!;
}

const A_LEDGER = { rows: [{ id: 9, currency: 'diamond', amount: 4200, balance_after: 4200, reason: 'Hediye', ref: 'gift:1', counterparty: null, created_at: '2026-12-01T10:00:00Z' }] };
const A_EARNINGS = { diamonds: 4200, withdrawable: 1000, locked: 3200, locks: [{ id: 1, amount: 3200, unlockAt: '2026-12-09T10:00:00Z', channel: 'store', source: 'gift', from: null }] };
const A_WITHDRAWALS = {
  withdrawals: [{ id: 5, diamonds: 1000, usd: 10, method: 'iban', holder: 'A Kişi', account: 'TR** 1234', status: 'paid', statusLabel: 'Ödendi', note: '', createdAt: '2026-11-30T10:00:00Z', decidedAt: null }],
  withdrawable: 1000,
  locked: 3200,
  rules: { minDiamonds: 100, maxDiamonds: 100000, weeklyDiamonds: 100000, weekUsed: 0 },
};

describe('Bildirim kaydı hesaba göre', () => {
  test('oturum bitip başka hesap girince telefon yeniden kaydolur; dinleyiciler birikmez', async () => {
    await push.startPush();
    const registers = () => seen.filter((s) => s.path === '/api/push/register').length;
    assert.equal(registers(), 1);
    const listening = notifications.listeners;
    // The session ended (SignInAgain): back to the welcome screen, then B signs in on the same phone.
    live.switchTo(null);
    live.switchTo('B');
    await push.startPush();
    assert.equal(registers(), 2, 'B için yeniden kaydolur');
    assert.equal(notifications.listeners, listening, 'eski dinleyiciler kaldırıldı');
  });

  test('"Çıkış yap": mağaza hesabı unuttuktan sonra da anahtar sunucudan silinir', async () => {
    await push.startPush();
    live.switchTo(null);
    await push.stopPush();
    assert.deepEqual(
      seen.filter((s) => s.path === '/api/push/unregister').map((s) => s.body?.token),
      ['fcm-token-1'],
    );
  });
});

describe('Bildirime dokunarak açılan uygulama', () => {
  test('telefon sunucuya kaydolamasa da dokunulan bildirim açılır; dinleyici bir tane kalır', async () => {
    live.switchTo('C');
    const pushes = ((globalThis as unknown as { __routerPushes?: unknown[] }).__routerPushes ??= []);
    pushes.length = 0;
    const before = notifications.listeners;
    notifications.tapped = { notification: { request: { content: { data: { type: 'follow', userId: '11111111-2222-3333-4444-555555555555' } } } } };
    route = (s) => (s.path === '/api/push/register' ? { status: 503, body: { error: 'Sunucu meşgul' } } : { body: {} });
    await push.startPush();
    assert.equal(pushes.length, 1, 'bildirimin gösterdiği yer açıldı');
    assert.equal(notifications.tapped, null, 'bir kez');
    route = () => ({ body: {} });
    await push.startPush();
    assert.equal(pushes.length, 1);
    assert.equal(notifications.listeners - before, 2, 'dokunma ve anahtar dinleyicisi, ikisi de bir tane');
  });
});

describe('Cüzdan, Gelir ve Para çek hesaba göre', () => {
  test('soğuk açılışta giriş bitmeden başlayan okuma atılmaz, girişten sonra yeniden okunur', async () => {
    live.switchTo(null);
    route = async (s) => {
      if (myId() === null) live.switchTo('A');
      return s.path === '/api/ledger' ? { body: A_LEDGER } : s.path === '/api/wallet/earnings' ? { body: A_EARNINGS } : { body: {} };
    };
    const myId = () => live.id;
    await earnings.loadLedger();
    assert.deepEqual([screens().ledger.status, screens().ledger.rows.length], ['ready', 1]);
    live.switchTo(null);
    await earnings.loadEarnings();
    assert.deepEqual([screens().earnings.status, screens().earnings.diamonds], ['ready', 4200]);
  });

  test('ilk okuma başarısızsa bekleyen talepler bir sonraki turda yine sorulur', async () => {
    live.switchTo('D');
    route = () => ({ status: 503, body: { error: 'Sunucu meşgul' } });
    await assert.rejects(withdraw.settleWithdrawals());
    route = (s) => (s.path === '/api/wallet/withdrawals' ? { body: A_WITHDRAWALS } : { body: {} });
    await withdraw.settleWithdrawals();
    assert.equal(screens().withdraw.list.length, 1);
    seen = [];
    await withdraw.settleWithdrawals();
    assert.equal(seen.length, 0, 'okunduktan sonra yalnızca bekleyen varsa sorulur');
  });

  test('B girince A’nın satırları, bakiyesi ve talepleri görünmez; B’nin okuması başarısızsa da', async () => {
    route = (s) => (s.path === '/api/ledger' ? { body: A_LEDGER } : s.path === '/api/wallet/earnings' ? { body: A_EARNINGS } : s.path === '/api/wallet/withdrawals' ? { body: A_WITHDRAWALS } : { body: {} });
    await earnings.loadLedger();
    await earnings.loadEarnings();
    await withdraw.settleWithdrawals();
    let now = screens();
    assert.deepEqual([now.ledger.rows.length, now.earnings.diamonds, now.withdraw.list.length], [1, 4200, 1], 'A kendi verisini görür');

    live.switchTo('B');
    route = () => ({ status: 503, body: { error: 'Sunucu meşgul' } });
    await earnings.loadLedger();
    await earnings.loadEarnings();
    await withdraw.settleWithdrawals().catch(() => {});
    now = screens();
    assert.deepEqual(now.ledger, { status: 'error', rows: [] }, 'A’nın hareketleri yok, hata görünür');
    assert.deepEqual([now.earnings.status, now.earnings.diamonds, now.earnings.locks.length], ['error', 0, 0], 'A’nın elmasları ve kilitleri yok');
    assert.deepEqual([now.withdraw.list.length, now.withdraw.withdrawable], [0, 0], 'A’nın talepleri yok');
    assert.ok(seen.some((s) => s.path === '/api/wallet/withdrawals'), 'B’nin talepleri okunur (A’nınki sayılmaz)');
  });

  test('A için başlayan okuma B girdikten sonra gelirse alınmaz', async () => {
    let answer: (r: { body: unknown }) => void = () => {};
    route = (s) => (s.path === '/api/ledger' ? new Promise((r) => (answer = r)) : { body: {} });
    const reading = earnings.loadLedger();
    await new Promise((r) => setTimeout(r, 10));
    live.switchTo('B');
    answer({ body: A_LEDGER });
    await reading;
    assert.deepEqual(screens().ledger.rows, [], 'A’nın geç gelen satırları B’ye yazılmaz');
  });
});
