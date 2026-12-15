// Kazanç duyurusu (owners, 14 Dec 2026: "Evet, geri getir"; docs/HEDIYE_YONETIMI.md "Kazanç duyurusu"): a big Şanslı
// win (lucky.mjs), a big win paid by a game (game-providers.mjs) and a room's rocket launch (room-rocket.mjs, "bu bantta
// odalarda patlayan roket bildirimleri de olsun") are told at once to everyone with the app open, in the banner line on
// top of the room they are in. The floors and switches: Canlı ayarlar › Kazanç duyurusu (win-news-rules.mjs).
//
// Who hears it: the live lines opened with ?wins=1 (live-line.mjs lineWin; an older app's line never asks, since it
// would take an unknown event for "read everything again") whose owner's profile country (none counts as TR) is the
// winner's (a launch: the room owner's), and who isn't in a block either way with the winner. The winner's own phone
// hears it too: it shows them the banner the moment the others see it. A Test hesabı (Canlı ayarlar › test_ids) is
// never announced: their wins are tests. Nobody's name goes out when they chose Gizlilik › "Adım genel duyurularda
// görünmesin" (privacy.mjs global_hide_name): no id, name or photo, the phones write "Bir kullanıcı". A Şanslı win
// names its room as a global gift does (global-gifts.mjs: an open room, "Bulunduğum odayı göster" on, the name not
// hidden), a game win names none (games are played outside rooms), and a launch is announced only from a room anyone
// may enter (no password, not members-only, not resting): its banner leads there.
//
// No pacing here: the phones keep at most 6 waiting, skip one older than 30 s and merge one person's run of wins of the
// same gift (app lib/broadcast). The event, best effort and sent after the money moved (a failure only loses the banner):
//   { type: 'win', id ('l<send>' | 'g<provider>:<tx>' | 'r<launch>'), kind ('gift' | 'game' | 'rocket'; a gift with a draw: 'gift'),
//     from { id, name, avatar } (all null: a hidden name; a launch: none), gift { id, name, emoji, icon } | null,
//     game { name, icon } | null, mult (a multiple, or null), coins, level (a launch's), room { id, title } | null }
import { db, filesOut } from './core.mjs';
import { lineWin, winListeners } from './live-line.mjs';
import { live } from './live-settings.mjs';
import { testAccountsOf } from './test-admin.mjs';
import { gameMult, gameWinNews, luckyWinNews, rocketNews } from './win-news-rules.mjs';

const clip = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null);

/** The winner as the banner names them, their country, and whether their room may be named; null: not announced. */
async function winnerOf(uid) {
  const id = String(uid).toLowerCase();
  if ((await testAccountsOf(db, [id])).size) return null;
  const r = (
    await db.query(
      `SELECT u.id, u.name, u.avatar_url, coalesce(p.global_hide_name, false) AS hide, coalesce(p.show_current_room, true) AS shows_room,
              coalesce(x.country, 'TR') AS country
         FROM users u LEFT JOIN privacy_settings p ON p.user_id = u.id LEFT JOIN profile_extras x ON x.user_id = u.id
        WHERE u.id = $1 AND u.deleted_at IS NULL`,
      [id],
    )
  ).rows[0];
  if (!r) return null;
  return {
    id: r.id,
    country: r.country,
    showsRoom: r.shows_room && !r.hide,
    from: r.hide ? { id: null, name: null, avatar: null } : { id: r.id, name: clip(r.name, 60), avatar: clip(r.avatar_url, 500) },
  };
}

/** A room anyone could enter now (no password, not members-only, not resting, open): { id, title, owner } or null. */
async function openRoom(roomId) {
  if (!roomId) return null;
  const r = await db.query(
    "SELECT id, title, owner FROM rooms WHERE id = $1 AND closed_at IS NULL AND password_hash IS NULL AND room_type <> 'private' AND paused_at IS NULL",
    [String(roomId).replace(/^oda-/, '')],
  );
  return r.rows[0] ?? null;
}

/** To the lines that asked for the wins whose owner is of `country` and in no block with `uid` (a launch: none). */
async function deliver(event, country, uid = null) {
  const ids = winListeners();
  if (!ids.length) return 0;
  const r = await db.query(
    `SELECT x.id FROM unnest($1::uuid[]) AS x(id) LEFT JOIN profile_extras p ON p.user_id = x.id
      WHERE coalesce(p.country, 'TR') = $2
        AND ($3::uuid IS NULL OR NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = x.id AND b.blocked = $3) OR (b.blocked = x.id AND b.blocker = $3)))`,
    [ids, country, uid],
  );
  if (r.rowCount) lineWin(r.rows.map((x) => x.id), filesOut(JSON.stringify(event)));
  return r.rowCount;
}

const safe = (what, fn) =>
  fn().catch((e) => {
    console.error(`win news ${what}`, String(e?.message ?? e).slice(0, 200));
  });

/**
 * A paid Şanslı send (lucky.mjs, after its transaction, never a replay): `row` its lucky_sends row, `gift` the package
 * ({ id, name, emoji }), `icon` its picture (or null), `roomId` its server room (or null). Never throws.
 */
export function announceLuckyWin({ uid, row, gift, icon = null, roomId = null }) {
  const best = Number(row.best_mult);
  const coins = Number(row.payout);
  if (!luckyWinNews({ best, payout: coins }, live())) return Promise.resolve();
  return safe('lucky', async () => {
    const w = await winnerOf(uid);
    if (!w) return;
    const room = w.showsRoom ? await openRoom(roomId) : null;
    await deliver(
      {
        type: 'win',
        id: `l${row.id}`,
        kind: 'gift',
        from: w.from,
        gift: { id: clip(gift.id, 40), name: clip(gift.name, 40), emoji: clip(gift.emoji, 16), icon: clip(icon, 600) },
        game: null,
        mult: best,
        coins,
        level: null,
        room: room ? { id: room.id, title: clip(room.title, 80) } : null,
      },
      w.country,
      w.id,
    );
  });
}

/**
 * A game's win paid now (game-providers.mjs credit, never a replay): `coins` its whole coins, `wonCents` / `stakedCents`
 * this win and its round's stakes in hundredths (the multiple, when it is ×2 or more), `game` the provider_games id.
 */
export function announceGameWin({ uid, provider, txId, game, coins, wonCents = null, stakedCents = null }) {
  if (!gameWinNews(coins, live())) return Promise.resolve();
  return safe('game', async () => {
    const w = await winnerOf(uid);
    if (!w) return;
    const g = (await db.query('SELECT name, icon FROM provider_games WHERE id = $1', [game])).rows[0];
    if (!g) return;
    await deliver(
      {
        type: 'win',
        id: clip(`g${provider}:${txId}`, 64),
        kind: 'game',
        from: w.from,
        gift: null,
        game: { name: clip(g.name, 40), icon: clip(g.icon, 600) },
        mult: gameMult(wonCents, stakedCents),
        coins: Number(coins),
        level: null,
        room: null,
      },
      w.country,
      w.id,
    );
  });
}

/**
 * Oyun merkezi's winners line (owners, 15 Dec 2026: the casino hall): the game wins of the last 24 hours that were
 * announced (gameWinNews: the same switch and floor), newest first, at most 20, told as the banner tells them: the
 * viewer's own country, nobody in a block with them, no Test hesabı, a hidden name as null. Read only.
 */
export async function recentGameWins(viewer) {
  const s = live();
  if (!gameWinNews(Math.max(1, s.winNewsGamesMinCoins), s)) return [];
  const r = await db.query(
    `SELECT t.user_id, coalesce(t.cents, t.amount * 100) AS cents, t.created_at, u.name, coalesce(p.global_hide_name, false) AS hide, g.name AS game, g.icon
       FROM game_wallet_tx t JOIN users u ON u.id = t.user_id JOIN provider_games g ON g.id = t.game
       LEFT JOIN privacy_settings p ON p.user_id = u.id LEFT JOIN profile_extras x ON x.user_id = u.id
      WHERE t.kind = 'credit' AND t.created_at > now() - interval '24 hours' AND coalesce(t.cents, t.amount * 100) >= $1 AND u.deleted_at IS NULL
        AND coalesce(x.country, 'TR') = (SELECT coalesce(max(country), 'TR') FROM profile_extras WHERE user_id = $2)
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $2 AND b.blocked = t.user_id) OR (b.blocked = $2 AND b.blocker = t.user_id))
      ORDER BY t.created_at DESC LIMIT 40`,
    [s.winNewsGamesMinCoins * 100, viewer],
  );
  const tests = await testAccountsOf(db, [...new Set(r.rows.map((w) => String(w.user_id).toLowerCase()))]);
  return r.rows
    .filter((w) => !tests.has(String(w.user_id).toLowerCase()))
    .slice(0, 20)
    .map((w) => ({ name: w.hide ? null : clip(w.name, 60), game: clip(w.game, 40), icon: clip(w.icon, 600), coins: Math.floor(Number(w.cents) / 100), at: w.created_at }));
}

/** A room's rocket launched (room-rocket.mjs launchRockets): `launch` its id, `level` 1–5. */
export function announceRocket({ roomId, launch, level }) {
  if (!rocketNews(level, live())) return Promise.resolve();
  return safe('rocket', async () => {
    const room = await openRoom(roomId);
    if (!room) return;
    const owner = (await db.query("SELECT coalesce(x.country, 'TR') AS country FROM rooms r LEFT JOIN profile_extras x ON x.user_id = r.owner WHERE r.id = $1", [room.id])).rows[0];
    await deliver(
      { type: 'win', id: `r${launch}`, kind: 'rocket', from: null, gift: null, game: null, mult: null, coins: 0, level: Number(level), room: { id: room.id, title: clip(room.title, 80) } },
      owner?.country ?? 'TR',
    );
  });
}
