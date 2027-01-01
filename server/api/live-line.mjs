// The live line (Güncelleme 3, item 2): while the app is open, each phone keeps one GET /api/live open and the
// server writes a short event there the moment something happens for that person: a message, a call ringing or
// answered or ended, a follow, a gift, a bond or family request… The phone then reads that thing again at once
// instead of waiting for its next poll (3 to 15 s), so the other side sees it within a second.
//
//   GET /api/live   (Bearer)  → text/event-stream: "data: {"type":"message","from":"…"}" lines, a comment
//                               every LIVE_BEAT_MS (20 s) so idle connections stay open and dead ones are found.
//   GET /api/live?global=1    the same, and the global gifts (lineGlobal, global-gifts.mjs).
//   GET /api/live?wins=1      the same, and the wins and rocket launches announced to everyone (lineWin, win-news.mjs).
//   GET /api/live?family=1    the same, and my family chat's changes (lineFamily, family-chat.mjs): a newer app asks;
//                             an older one would take each line of a busy family for "read everything again".
//   GET /api/live?dm=1        the same, and every message to me, also those that send me no push (lineMessage): a
//                             newer app reads its open chat on the line and only seldom on its own.
//   GET /api/live?match=1     the same, and Hemen Tanış's cards opening and closing (lineMatch, match-rings.mjs).
//   GET /api/live?roomlevel=1 the same, and a room reaching a high level (lineRoomLevel, room-celebrate.mjs; an app after 1.2.13).
//   GET /api/live?meet=1      the same, and the cards men get when a streamer waits (an app after 1.2.12).
//
// Server-Sent Events: plain HTTP, no extra package, and Caddy passes the stream through as it is written. An event
// says only what changed (its type and ids, never a message's text or a name): the phone reads the thing itself
// through the usual routes, with their usual checks, so a line can't show anyone anything they couldn't read.
// Two kinds are different: a global gift ('global_gift', lineGlobal) and a win or a launch ('win', lineWin) carry their
// banner's names, gift and room, since they are public by design and a read by every phone after every change would cost far more than the line itself.
// The lines live in this process's memory (one API process). The polls stay: they cover a line that is down.
import { afterCommit, auth, limit } from './core.mjs';

/** Open lines by user id. A phone that reconnects before its old line is noticed gone has two for a moment. */
const lines = new Map();
/** The lines of an app that shows the global gifts (global-gifts.mjs; an older one: "read everything again"). */
const globalLines = new WeakSet();
/** The lines of an app that shows Kazanç duyurusu's banner (win-news.mjs; an older one: "read everything again"). */
const winLines = new WeakSet();
/** The lines of an app that reads the family chat's changes from the line (family-chat.mjs). */
const familyLines = new WeakSet();
/** The lines of an app that hears every message to its person on the line (lineMessage). */
const dmLines = new WeakSet();
/** The lines of an app that shows Hemen Tanış's cards (match-rings.mjs; an older one: "read everything again"). */
const matchLines = new WeakSet();
/** The lines of an app that shows a man the card of a waiting streamer, with what it costs him (an older one can't say it). */
const meetLines = new WeakSet();
/** The lines of an app that shows Seviye kutlaması (room-celebrate.mjs; an older one: "read everything again"). */
const roomLevelLines = new WeakSet();
/** The session (its hash) each line was opened with: a sign-in on another phone ends those lines (endSessionLines). */
const lineSession = new WeakMap();
const MAX_PER_USER = 3;
const BEAT_MS = Number(process.env.LIVE_BEAT_MS) >= 50 ? Number(process.env.LIVE_BEAT_MS) : 20_000;

/** Opens my line (after the usual sign-in and ban checks, which throw before anything is written). */
export async function openLine(req, res) {
  const me = await auth(req);
  const id = String(me.id);
  const ask = new URL(req.url ?? '/', 'http://line').searchParams;
  if (ask.get('global') === '1') globalLines.add(res);
  if (ask.get('wins') === '1') winLines.add(res);
  if (ask.get('family') === '1') familyLines.add(res);
  if (ask.get('dm') === '1') dmLines.add(res);
  if (ask.get('match') === '1') matchLines.add(res);
  if (ask.get('meet') === '1') meetLines.add(res);
  if (ask.get('roomlevel') === '1') roomLevelLines.add(res);
  lineSession.set(res, me.session_hash);
  // no-transform: nothing on the way (Caddy's compression) may hold the events back to pack them.
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
  res.write('retry: 3000\n: ok\n\n');
  let mine = lines.get(id);
  if (!mine) lines.set(id, (mine = new Set()));
  // More than a phone or two at once: the oldest line goes.
  while (mine.size >= MAX_PER_USER) {
    const old = mine.values().next().value;
    mine.delete(old);
    old.end();
  }
  mine.add(res);
  const beat = setInterval(() => res.write(': \n\n'), BEAT_MS);
  beat.unref();
  res.on('close', () => {
    clearInterval(beat);
    mine.delete(res);
    if (!mine.size && lines.get(id) === mine) lines.delete(id);
  });
}

/** Only the short facts of an event go out: ids, kinds and flags, never text (a message, a name). */
function facts(data) {
  const out = {};
  for (const [k, v] of Object.entries(data ?? {})) {
    if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string' && v.length <= 64 && /^[\w:.-]*$/.test(v)) out[k] = v;
  }
  return out;
}

/** Tells these people's open phones that `type` changed for them (e.g. 'message' with { from }). Never throws. */
export function line(userIds, type, data = {}) {
  if (!lines.size) return;
  const event = `data: ${JSON.stringify({ ...facts(data), type })}\n\n`;
  for (const uid of new Set(userIds.map(String))) {
    for (const res of lines.get(uid) ?? []) {
      try {
        res.write(event);
      } catch {
        // A line that just broke: its 'close' removes it.
      }
    }
  }
}

/**
 * Coins or diamonds taken from these people (a store refund or chargeback, a load or wholesale reversed, an invite
 * reward revoked): once the transaction on `c` commits, their open phones read the balance again ('wallet'), as they
 * do for a top-up's notice, instead of at their next poll (about a minute while the line is open). An older app
 * takes it for "read everything again", the balance included.
 */
export function lineWallet(c, userIds) {
  const ids = [...new Set(userIds.filter(Boolean).map(String))];
  if (ids.length) afterCommit(c, () => line(ids, 'wallet'));
}

/** Tells these people's newer phones that their family chat changed ({ family, id }); the phone reads it again. */
export function lineFamily(userIds, data = {}) {
  if (!lines.size) return;
  const event = `data: ${JSON.stringify({ ...facts(data), type: 'family_chat' })}

`;
  for (const uid of new Set(userIds.map(String))) {
    for (const res of lines.get(uid) ?? []) {
      if (!familyLines.has(res)) continue;
      try {
        res.write(event);
      } catch {
        // A line that just broke: its 'close' removes it.
      }
    }
  }
}

/**
 * A message to these people that sends them no push (their Bildirimler, or a stranger's under "Yalnız yakınlarım"):
 * the newer phones (dm=1) still hear it, as they do a message that pushes (notify's own line), and read the chat at
 * once. An older app isn't told, as before: it reads an open chat every 3 s. Never throws.
 */
export function lineMessage(userIds, data = {}) {
  if (!lines.size) return;
  const event = `data: ${JSON.stringify({ ...facts(data), type: 'message' })}\n\n`;
  for (const uid of new Set(userIds.map(String))) {
    for (const res of lines.get(uid) ?? []) {
      if (!dmLines.has(res)) continue;
      try {
        res.write(event);
      } catch {
        // A line that just broke: its 'close' removes it.
      }
    }
  }
}

/** Who has a line open that shows Hemen Tanış's cards (match-rings.mjs picks who of them gets one); `meet`: a waiting streamer's. */
export function matchListeners(meet = false) {
  const asked = meet ? meetLines : matchLines;
  const out = [];
  for (const [uid, mine] of lines) if ([...mine].some((res) => asked.has(res))) out.push(uid);
  return out;
}
/** A Hemen Tanış card opened or closed ({ ring, on }) for these people's lines that asked for it. Never throws. */
export function lineMatch(userIds, data = {}, meet = false) {
  if (!lines.size) return;
  const asked = meet ? meetLines : matchLines;
  const event = `data: ${JSON.stringify({ ...facts(data), type: 'match_ring' })}\n\n`;
  for (const uid of new Set(userIds.map(String))) {
    for (const res of lines.get(uid) ?? []) {
      if (!asked.has(res)) continue;
      try {
        res.write(event);
      } catch {
        // A line that just broke: its 'close' removes it.
      }
    }
  }
}

/** Who has a line open that asked for Seviye kutlaması (room-celebrate.mjs leaves out those in a block with the owner). */
export function roomLevelListeners() {
  const out = [];
  for (const [uid, mine] of lines) if ([...mine].some((res) => roomLevelLines.has(res))) out.push(uid);
  return out;
}
/** A room's new level to these people's lines that asked for it: `json` is the event as it goes. Never throws. */
export function lineRoomLevel(userIds, json) {
  const event = `data: ${json}\n\n`;
  for (const uid of new Set([...userIds].map(String))) {
    for (const res of lines.get(uid) ?? []) {
      if (!roomLevelLines.has(res)) continue;
      try {
        res.write(event);
      } catch {
        // A line that just broke: its 'close' removes it.
      }
    }
  }
}

/** Who has a line open that asked for the global gifts (global-gifts.mjs picks who of them hears one). */
export function globalListeners() {
  const out = [];
  for (const [uid, mine] of lines) if ([...mine].some((res) => globalLines.has(res))) out.push(uid);
  return out;
}
/** A global gift (global-gifts.mjs) to these people's lines that asked for it: `json` is the event as it goes. Never throws. */
export function lineGlobal(userIds, json) {
  if (!lines.size || typeof json !== 'string') return;
  const event = `data: ${json}\n\n`;
  for (const uid of new Set([...userIds].map(String))) {
    for (const res of lines.get(uid) ?? []) {
      if (!globalLines.has(res)) continue;
      try {
        res.write(event);
      } catch {
        // A line that just broke: its 'close' removes it.
      }
    }
  }
}

/** Who has a line open that asked for the wins (win-news.mjs picks who of them hears one). */
export function winListeners() {
  const out = [];
  for (const [uid, mine] of lines) if ([...mine].some((res) => winLines.has(res))) out.push(uid);
  return out;
}
/** A win or a rocket launch (win-news.mjs) to these people's lines that asked for it: `json` as it goes. Never throws. */
export function lineWin(userIds, json) {
  if (!lines.size || typeof json !== 'string') return;
  const event = `data: ${json}\n\n`;
  for (const uid of new Set([...userIds].map(String))) {
    for (const res of lines.get(uid) ?? []) {
      if (!winLines.has(res)) continue;
      try {
        res.write(event);
      } catch {
        // A line that just broke: its 'close' removes it.
      }
    }
  }
}

/**
 * Tek cihaz (single-device.mjs): the lines of these sessions of `uid` hear `event` once and are closed, so the old
 * phone signs out now. The account's other lines (the new phone's) stay. Never throws.
 */
export function endSessionLines(uid, hashes, event) {
  const mine = lines.get(String(uid));
  if (!mine) return;
  const out = `data: ${JSON.stringify(facts(event))}\n\n`;
  for (const res of [...mine]) {
    if (!hashes.has(lineSession.get(res))) continue;
    mine.delete(res);
    try {
      res.write(out);
      res.end();
    } catch {
      // Already broken: nothing to tell.
    }
  }
  if (!mine.size && lines.get(String(uid)) === mine) lines.delete(String(uid));
}

/** Shutdown: every line ends, so the phones reconnect to the next process at once. */
export function closeLines() {
  for (const mine of lines.values()) for (const res of mine) res.end();
  lines.clear();
}

/**
 * Ayarlar › "Bağlantı testi": the phone asks for a ping on its own line and times how long it takes to come back.
 * Says how many of my lines are open, so the phone can tell "the server has no line from me" from "it is slow".
 */
export const lineRoutes = {
  async 'POST /api/live/ping'(req) {
    const me = await auth(req);
    limit(`lineping:${me.id}`, 20, 'Çok sık denedin, biraz bekle');
    const open = lines.get(String(me.id))?.size ?? 0;
    line([me.id], 'ping', { at: Date.now() });
    return { open };
  },
};

/** Open lines now (tests and the health note). */
export const lineCount = () => [...lines.values()].reduce((n, mine) => n + mine.size, 0);
