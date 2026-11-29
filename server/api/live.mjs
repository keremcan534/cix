// LiveKit (voice): the join token, and who is in which room from LiveKit's webhooks.
//
//   GET  /token?room=&password=&via=  → { token, ttl, via }  (rooms.mjs voiceAccess decides who may join; via:
//                                                              followed from their profile, followedVia)
//   POST /api/livekit/webhook     LiveKit → us, signed       (participant joined / left, room started / finished,
//                                                              track published / unpublished: a voice room's mic)
//   GET  /api/rooms/live          → { rooms: [{ room, listeners }] }   (every voice room with people in it)
//
// livekit.yaml sends the webhooks: webhook.api_key = our key, urls = [http://127.0.0.1:7890/api/livekit/webhook]
// (server/infra/livekit.yaml). Each one carries a JWT signed with the API secret whose sha256 claim is the
// body's hash, so nobody else can fake presence. If LiveKit restarts and misses "left" events, the cleanup
// asks LiveKit's own API (LIVEKIT_API_URL, e.g. http://127.0.0.1:7880) which rooms are open and forgets the rest.
// A server room nobody is in stays open: its blacklist, admins, room mutes and password belong to the room id,
// and the owner's next "Oda oluştur" gets the same room back (rooms.mjs, 409 → their open room). Instead, once
// webhooks arrive, GET /api/rooms leaves other people's empty rooms out of the list (presenceTracked).
//
// A token is only for an open server room the person may enter (rooms.mjs voiceAccess), with their own account
// as the identity, and lives LIVEKIT_TOKEN_TTL_S seconds (default 600; LiveKit renews it for a connected
// participant). Closing a room deletes it in LiveKit and a kick or blacklist removes the person at once
// (RoomService over Twirp, LIVEKIT_API_URL), so nobody stays in with a token they already had.
import crypto from 'node:crypto';

import { HttpError, UUID, auth, blockedBetween, db, env, filesOut, readRaw } from './core.mjs';
import { privacyOf } from './privacy.mjs';
import { roomEntered } from './referrals.mjs';
import { eventJoined, eventRoomFinished } from './events.mjs';
import { connectionEnded, roomEnded, sessionsEnded, trackPublished, trackUnpublished } from './media-minutes.mjs';
import { leftVoiceRoom, mayStay, refreshRoomMetaSoon, voiceAccess, voiceRoomStarted } from './rooms.mjs';
import { voiceGrant } from './sanctions.mjs';
import { noteRoomVisit } from './room-rank.mjs';
import { coupleEntered } from './relationship-room.mjs';

export const [LK_KEY, LK_SECRET] = (env.LIVEKIT_KEYS ?? '').split(/:\s*/);
if (!LK_KEY || !LK_SECRET) throw new Error('LIVEKIT_KEYS missing');
const TOKEN_TTL = (() => {
  const n = Number(env.LIVEKIT_TOKEN_TTL_S ?? 600);
  return Number.isSafeInteger(n) && n >= 60 && n <= 24 * 3600 ? n : 600;
})();
const ROOM = /^[A-Za-z0-9_-]{1,64}$/;
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
const sign = (body) => crypto.createHmac('sha256', LK_SECRET).update(body).digest('base64url');

/** An HS256 JWT signed with our LiveKit secret. */
export function liveKitJwt(claims, ttl) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: LK_KEY, nbf: now - 10, exp: now + ttl, ...claims })}`;
  return `${body}.${sign(body)}`;
}

/** Checks a webhook's Authorization JWT against the raw body; returns the parsed event. */
export function verifyWebhook(raw, authorization) {
  const jwt = String(authorization ?? '').replace(/^Bearer\s+/i, '');
  const [h, p, s] = jwt.split('.');
  if (!h || !p || !s) throw new HttpError(401, 'İmza yok');
  const expected = Buffer.from(sign(`${h}.${p}`));
  if (expected.length !== Buffer.byteLength(s) || !crypto.timingSafeEqual(expected, Buffer.from(s))) throw new HttpError(401, 'İmza geçersiz');
  const claims = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== LK_KEY || (claims.exp && claims.exp < now - 60) || (claims.nbf && claims.nbf > now + 60)) throw new HttpError(401, 'İmza geçersiz');
  // LiveKit writes the hash in standard base64; compare the bytes so either alphabet works.
  const hash = crypto.createHash('sha256').update(raw).digest();
  if (typeof claims.sha256 !== 'string' || !hash.equals(Buffer.from(claims.sha256, 'base64'))) throw new HttpError(401, 'Gövde imzayla uyuşmuyor');
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Geçersiz JSON');
  }
}

const clip = (v) => (typeof v === 'string' ? v.slice(0, 64) : '');

/**
 * True once a signed webhook has come from LiveKit since this process started: room_presence then says who is in
 * which room, and the room list can leave empty rooms out. Until then (no webhook set up, or just restarted) a
 * room's 0 means "not known", and every open room is listed as before.
 */
let webhooksSeen = false;
export const presenceTracked = () => webhooksSeen;

/**
 * Time in a room feeds the agency's activity measure (agency-perf.mjs). Identities are user ids. The day's voice
 * and video minutes for the finance panel count everyone (media-minutes.mjs).
 */
async function logPresence(gone) {
  await sessionsEnded(gone.rows);
  for (const x of gone.rows) {
    if (!UUID.test(x.identity)) continue;
    await db.query(
      'INSERT INTO presence_log (user_id, room, joined_at, left_at, seconds) SELECT $1, $2, $3, now(), greatest(0, extract(epoch FROM now() - $3::timestamptz))::int WHERE EXISTS (SELECT 1 FROM users WHERE id = $1)',
      [x.identity, x.room, x.joined_at],
    );
  }
}

async function onEvent(e) {
  const room = clip(e.room?.name);
  if (!room) return;
  const who = clip(e.participant?.identity);
  const sid = clip(e.participant?.sid);
  switch (e.event) {
    case 'participant_joined': {
      if (!who) break;
      // LiveKit renews a connected person's token on its own: a ban, a closed room or a block since then
      // is enforced here.
      const ok = await mayStay(room, who);
      if (ok === 'closed') {
        await deleteVoiceRoom(room);
        break;
      }
      if (ok === 'no') {
        await removeFromVoice(room, who);
        break;
      }
      // A reconnect keeps the first join time, so the time in the room isn't cut short.
      await db.query('INSERT INTO room_presence (room, identity, sid) VALUES ($1, $2, $3) ON CONFLICT (room, identity) DO UPDATE SET sid = EXCLUDED.sid', [room, who, sid]);
      presenceChanged(room);
      // Arkadaşını Getir: an invitee's room entry pays their waiting invite (referrals.mjs; never fails the webhook).
      await roomEntered(who, room);
      // A running event in the room counts them as come (events.mjs; never fails the webhook).
      await eventJoined(room, who);
      // İlişki Lv5: their partner came in just before: the room plays the couple's entrance (never fails the webhook).
      await coupleEntered(room, who, roomPacket);
      break;
    }
    case 'participant_left':
    case 'participant_connection_aborted':
      // Only this connection: after a reconnect the new one has another sid.
      if (who) {
        const gone = await db.query("DELETE FROM room_presence WHERE room = $1 AND identity = $2 AND (sid = $3 OR $3 = '') RETURNING room, identity, joined_at", [room, who, sid]);
        if (gone.rowCount) presenceChanged(room);
        await logPresence(gone);
        // Its mics are off too (a voice room's speaking time, media-minutes.mjs).
        await connectionEnded(room, who, sid);
        // Gone from the room: no longer waiting for a mic (not after a reconnect, which keeps another sid).
        if (gone.rowCount) await leftVoiceRoom(room, who);
      }
      break;
    case 'room_started':
      // Someone with a still-valid token can start a room again after it was closed.
      if ((await mayStay(room, '')) === 'closed') await deleteVoiceRoom(room);
      await logPresence(await db.query('DELETE FROM room_presence WHERE room = $1 RETURNING room, identity, joined_at', [room]));
      await roomEnded(room);
      // The new LiveKit room gets the room's locked mics, layout and mic queue (rooms.mjs pushRoomMeta).
      await voiceRoomStarted(room);
      break;
    case 'room_finished':
      await logPresence(await db.query('DELETE FROM room_presence WHERE room = $1 RETURNING room, identity, joined_at', [room]));
      await roomEnded(room);
      // The room emptied and closed: its running event ends (events.mjs).
      await eventRoomFinished(room);
      break;
    // A mic on and off in a voice room: its speaking time (media-minutes.mjs, the finance panel's minutes).
    case 'track_published':
      await trackPublished(room, who, sid, e.track);
      break;
    case 'track_unpublished':
      await trackUnpublished(e.track);
      break;
    default:
  }
}

/**
 * One RoomService call on LiveKit's own API, signed with a short token carrying `grant`. False when
 * LIVEKIT_API_URL isn't set or LiveKit doesn't know the room or person (already gone).
 */
export async function roomService(method, body, grant) {
  if (!env.LIVEKIT_API_URL) return false;
  const r = await fetch(`${env.LIVEKIT_API_URL.replace(/\/$/, '')}/twirp/livekit.RoomService/${method}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${liveKitJwt({ video: grant }, 60)}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  if (r.status === 404) return false;
  if (!r.ok) throw new Error(`livekit ${method} ${r.status}`);
  return true;
}

/**
 * Who is in a voice room now, with their mic (`seat` attribute: "0"–"99", missing or "" = not on a mic) and DJ modu. null
 * when LIVEKIT_API_URL isn't set; throws when LiveKit can't be reached.
 */
export async function voiceParticipants(room) {
  if (!env.LIVEKIT_API_URL) return null;
  const r = await fetch(`${env.LIVEKIT_API_URL.replace(/\/$/, '')}/twirp/livekit.RoomService/ListParticipants`, {
    method: 'POST',
    headers: { authorization: `Bearer ${liveKitJwt({ video: { roomAdmin: true, room } }, 60)}`, 'content-type': 'application/json' },
    body: JSON.stringify({ room }),
    signal: AbortSignal.timeout(5_000),
  });
  if (r.status === 404) return [];
  if (!r.ok) throw new Error(`livekit ListParticipants ${r.status}`);
  const j = await r.json();
  // dj: in DJ modu now (dj-live.mjs writes the attribute; a phone can write its own too, so callers check who may).
  return (j.participants ?? []).map((p) => ({ identity: String(p.identity ?? ''), seat: /^\d{1,2}$/.test(p.attributes?.seat ?? '') ? Number(p.attributes.seat) : null, dj: p.attributes?.dj === '1' }));
}

/**
 * Dinamik oda sıralaması (room-rank.mjs): everyone in a voice room with when they came in (ms) and whether they sit on a
 * mic with their microphone on (an audio track that isn't muted). null without a voice server.
 */
export async function voiceParticipantsDetail(room) {
  if (!env.LIVEKIT_API_URL) return null;
  const r = await fetch(`${env.LIVEKIT_API_URL.replace(/\/$/, '')}/twirp/livekit.RoomService/ListParticipants`, {
    method: 'POST',
    headers: { authorization: `Bearer ${liveKitJwt({ video: { roomAdmin: true, room } }, 60)}`, 'content-type': 'application/json' },
    body: JSON.stringify({ room }),
    signal: AbortSignal.timeout(5_000),
  });
  if (r.status === 404) return [];
  if (!r.ok) throw new Error(`livekit ListParticipants ${r.status}`);
  const j = await r.json();
  return (j.participants ?? []).map((p) => {
    // LiveKit's JSON: joinedAt in seconds (a string), tracks with their type or source and muted.
    const joined = Number(p.joinedAt ?? p.joined_at ?? 0);
    const mic = (p.tracks ?? []).some((t) => (t.type === 'AUDIO' || t.source === 'MICROPHONE') && !t.muted);
    return { identity: String(p.identity ?? ''), seat: /^\d{1,2}$/.test(p.attributes?.seat ?? '') ? Number(p.attributes.seat) : null, joinedAt: joined > 0 ? joined * 1000 : Date.now(), micOn: mic };
  });
}

/** Ends a voice room for everyone in it. Never fails the caller: the room is closed in our records either way. */
export const deleteVoiceRoom = (room) =>
  roomService('DeleteRoom', { room }, { roomCreate: true }).catch((e) => (console.error('livekit DeleteRoom', room, String(e).slice(0, 200)), false));

/** Takes one person out of a voice room now (a kick or blacklist); the token route refuses them a new one. */
export const removeFromVoice = (room, identity) =>
  roomService('RemoveParticipant', { room, identity }, { roomAdmin: true, room }).catch((e) => (console.error('livekit RemoveParticipant', room, String(e).slice(0, 200)), false));

/** The voice rooms LiveKit has open now, with how many people are connected to each. */
async function listVoiceRooms(timeout = 10_000) {
  const r = await fetch(`${env.LIVEKIT_API_URL.replace(/\/$/, '')}/twirp/livekit.RoomService/ListRooms`, {
    method: 'POST',
    headers: { authorization: `Bearer ${liveKitJwt({ video: { roomList: true } }, 60)}`, 'content-type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(timeout),
  });
  if (!r.ok) throw new Error(`livekit ListRooms ${r.status}`);
  return ((await r.json()).rooms ?? []).map((x) => ({ name: String(x.name ?? ''), people: Math.max(0, Number(x.num_participants ?? x.numParticipants ?? 0) || 0) }));
}

/** Forgets presence in rooms LiveKit no longer has open (missed webhooks after a restart). */
async function cleanup() {
  const open = (await listVoiceRooms()).map((x) => x.name);
  await logPresence(await db.query('DELETE FROM room_presence WHERE NOT (room = ANY($1::text[])) RETURNING room, identity, joined_at', [open]));
}

/**
 * How many people are in each voice room right now, as LiveKit counts them (room name → people), read at most
 * every 10 s. The room lists show this, so the count is right even when LiveKit's webhooks don't reach us. null
 * when LIVEKIT_API_URL isn't set or LiveKit can't be reached: the caller then uses room_presence.
 * One read at a time: everyone who asks while LiveKit answers shares it (a whole room re-reads at once when the
 * room changes, docs/YUK_TESTI.md), so a busy moment costs LiveKit one ListRooms, not hundreds.
 */
let counts = { at: 0, from: 0, map: null, reading: null };
export async function voiceCounts() {
  if (!env.LIVEKIT_API_URL) return null;
  if (Date.now() - counts.at < 10_000) return counts.map;
  if (!counts.reading) {
    // When the read was asked: a webhook after this moment may not be in it (presenceNewer).
    const from = Date.now();
    counts.reading = listVoiceRooms(3_000)
      .then(
        (list) => new Map(list.map((x) => [x.name, x.people])),
        (e) => (console.error('livekit ListRooms counts', String(e).slice(0, 200)), null),
      )
      .then((map) => {
        counts = { at: Date.now(), from, map, reading: null };
        return map;
      });
  }
  return counts.reading;
}

/**
 * When a webhook last changed a room's people (this process's clock). Someone who left (or came) after the last
 * LiveKit count was asked for is already in room_presence: for that room the lists read room_presence until the next
 * count (owners, 22 Nov 2026: a room showed 2 people on Odalar for a while after one of the 2 left).
 */
const presenceAt = new Map();
function presenceChanged(room) {
  const now = Date.now();
  presenceAt.set(room, now);
  // Only the ones newer than a count matter; the map stays small.
  if (presenceAt.size > 5_000) for (const [r, at] of presenceAt) if (now - at > 60_000) presenceAt.delete(r);
}
/** True when room_presence knows of a change in `room` the cached LiveKit count may not have (voiceCounts). */
export const presenceNewer = (room) => (presenceAt.get(room) ?? 0) >= counts.from;

/**
 * The voice rooms LiveKit has open now, each with how many people are in it; null when LIVEKIT_API_URL isn't set or
 * LiveKit can't be reached (not known, which is not the same as none).
 */
export async function voiceRoomsNow() {
  if (!env.LIVEKIT_API_URL) return null;
  try {
    return await listVoiceRooms(3_000);
  } catch (e) {
    console.error('livekit ListRooms now', String(e).slice(0, 200));
    return null;
  }
}

/** Names of the voice rooms LiveKit has open now; none when it isn't set up or can't be reached. */
export async function openVoiceRooms() {
  if (!env.LIVEKIT_API_URL) return [];
  try {
    return (await listVoiceRooms(3_000)).map((x) => x.name);
  } catch (e) {
    console.error('livekit ListRooms open', String(e).slice(0, 200));
    return [];
  }
}

/**
 * One packet from the server to every phone in a voice room (sent with no participant, so the phones know no phone
 * wrote it: app lib/live/room-bus reportSignal). Never fails the caller: false when it didn't go out.
 */
export const roomPacket = (room, packet) =>
  // File addresses as the phones load them (core.mjs filesOut), like every HTTP answer: a look's new photo must load
  // on networks that can't reach the storage's own address.
  roomService('SendData', { room, data: Buffer.from(filesOut(JSON.stringify(packet))).toString('base64'), kind: 'RELIABLE' }, { roomAdmin: true, room }).catch(
    (e) => (console.error('livekit SendData', packet?.type, room, String(e).slice(0, 200)), false),
  );

/**
 * The server rooms (`oda-…`) a person's voice is in now: room_presence, and, because LiveKit's webhooks may not reach
 * us (then room_presence stays empty), every open room LiveKit says they are in (GetParticipant answers 404 for a room
 * they aren't in). Used to tell the rooms a person's look changed (economy.mjs announceLook).
 */
export async function voiceRoomsOf(uid) {
  const rooms = new Set((await db.query("SELECT DISTINCT room FROM room_presence WHERE identity = $1 AND room LIKE 'oda-%'", [uid])).rows.map((x) => x.room));
  const others = (await openVoiceRooms()).filter((room) => room.startsWith('oda-') && !rooms.has(room));
  // roomService answers true when the person is there and false for LiveKit's 404 (not there); a failure: not there.
  const there = await Promise.all(others.map((room) => roomService('GetParticipant', { room, identity: uid }, { roomAdmin: true, room }).then((found) => found === true, () => false)));
  others.forEach((room, i) => there[i] && rooms.add(room));
  return [...rooms];
}

/** Tells the phones in a server room to read the room again (level, mic count, layout). Best effort. */
export function announceRoom(room) {
  const data = Buffer.from(JSON.stringify({ type: 'room' })).toString('base64');
  roomService('SendData', { room, data, kind: 'RELIABLE' }, { roomAdmin: true, room }).catch((e) => console.error('livekit SendData room', room, String(e).slice(0, 200)));
}
if (env.LIVEKIT_API_URL) {
  const run = () => cleanup().catch((e) => console.error('presence cleanup', String(e).slice(0, 200)));
  // PRESENCE_SWEEP_MS: tests run it often; otherwise 30 s after start, then every 10 minutes.
  const every = Number(env.PRESENCE_SWEEP_MS);
  const ms = Number.isFinite(every) && every >= 100 ? every : 10 * 60_000;
  setTimeout(run, Math.min(ms, 30_000)).unref();
  setInterval(run, ms).unref();
}

/**
 * Came following someone (Güncelleme 7, item 15: "Kaan, Artemis'i takip ederek geldi"): `via`, the person whose
 * profile showed this room (presence-room.mjs), when they are in the room now, there is no block between us and they
 * show their room ("Bulunduğum odayı göster"). Then it goes in the token as the participant's `via` attribute, so
 * every phone in the room sees it as I come in; an older app reads no such attribute. Anything else is no `via`:
 * never a reason to refuse the token. TOKEN_VIA=0 (.env) leaves the attribute out of every token: the way back if a
 * LiveKit version ever refused a token that carries one (LiveKit reads the claim since 1.7; the tests run without a
 * real LiveKit).
 */
async function followedVia(room, me, via) {
  if (env.TOKEN_VIA === '0' || !via || !UUID.test(via) || via === me.id) return null;
  try {
    let here = (await db.query('SELECT 1 FROM room_presence WHERE room = $1 AND identity = $2', [room, via])).rowCount > 0;
    // No webhook seen yet (presenceTracked): LiveKit itself says whether they are there.
    if (!here && !webhooksSeen) here = await roomService('GetParticipant', { room, identity: via }, { roomAdmin: true, room }).catch(() => false);
    if (!here || (await blockedBetween(me.id, via))) return null;
    return (await privacyOf(db, via)).showCurrentRoom === false ? null : via;
  } catch (e) {
    console.error('token via', String(e?.message ?? e).slice(0, 200));
    return null;
  }
}

export const liveRoutes = {
  /** Voice token for an open server room: kicks, blacklist, blocks and the password (rooms.mjs voiceAccess). */
  async 'GET /token'(req, url) {
    const u = await auth(req);
    const room = url.searchParams.get('room') ?? '';
    if (!ROOM.test(room)) throw new HttpError(400, 'Geçersiz oda');
    await voiceAccess(room, u, url.searchParams.get('password'));
    // A family's members-only room (family-rooms.mjs, Aile Faz 2): only its members and the room's own staff.
    if (room.startsWith('oda-')) await (await import('./family-rooms.mjs')).familyRoomGate(room.slice(4), u);
    // The identity is the signed-in account, never a value from the request, so nobody can join as someone else.
    // Microphone, and the camera for a Video layout's camera seats (görüntülü yuva; the app sends it only from one).
    // No screen share.
    // canUpdateOwnMetadata: each phone shows which mic it sits on as its own participant attribute (app lib/live).
    // A mute (sanctions.mjs) takes the mic (voice) or room chat (text) away; seat and role stay as they are.
    const g = await voiceGrant(u.id, room);
    const video = { room, roomJoin: true, canPublish: g.canPublish, canPublishSources: ['microphone', 'camera'], canSubscribe: true, canPublishData: g.canPublishData, canUpdateOwnMetadata: true };
    const via = await followedVia(room, u, url.searchParams.get('via'));
    // Dinamik oda sıralaması: a visit to this owner's room (room-rank.mjs: "Tekrar gelen"). Best effort.
    if (room.startsWith('oda-')) await noteRoomVisit(room.slice(4), u.id);
    const token = liveKitJwt({ sub: u.id, name: u.name, video, ...(via && { attributes: { via } }) }, TOKEN_TTL);
    // The room's metadata (seat color, locked mics, layout, queue) written again for whoever joins (rooms.mjs).
    refreshRoomMetaSoon(room);
    return { token, ttl: TOKEN_TTL, canPublish: g.canPublish, canChat: g.canPublishData, via };
  },

  async 'POST /api/livekit/webhook'(req) {
    const raw = await readRaw(req, 64_000);
    const e = verifyWebhook(raw, req.headers.authorization);
    webhooksSeen = true;
    await onEvent(e);
    return { ok: true };
  },

  async 'GET /api/rooms/live'(req) {
    await auth(req);
    // 1v1 calls (call-<id>) are private: not in the list.
    const r = await db.query("SELECT room, count(*)::int AS n FROM room_presence WHERE room NOT LIKE 'call-%' GROUP BY room ORDER BY n DESC LIMIT 200");
    return { rooms: r.rows.map((x) => ({ room: x.room, listeners: x.n })) };
  },
};
