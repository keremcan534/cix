// Dans Pisti (docs/DANS_PISTI.md): while ready-made music plays in a room, gummy characters dance on a floor there. The
// gifts sent to the room meanwhile raise the floor's level (1 to 5): more characters, stronger lights, another scene.
// It only shows: nothing is won, nothing is paid out, nothing is left to chance, and the level comes from paid gifts the
// server itself took (an app never sends one). Off until staff open it (Canlı ayarlar, dance-rules.mjs DANCE_AMOUNTS).
//
// Ready-made music: our own songs, whose tempo we know, so every step lands on the beat. They are music_tracks rows with
// no owner: the READY ones come with this server (./fx/pist), others are added by the team (POST /api/admin/dance/track).
// A room opens its floor by playing one: POST /api/rooms/music { action: 'dance', track } (music.mjs; owner, admins,
// DJs). The floor has no switch of its own: it is there while the row playing is a ready-made one, so stopping the music
// or playing another song closes it, and YouTube on the shared screen hides it. Phones from before this feature hear the
// song like any other and see no floor.
//
// The level is worked out from room_dance (the coins and when the last gift came): the gift's own transaction adds to it
// (fuelDance, called by gifts.mjs after boss-seat.mjs bossGift locked the room's row, so one gift at a time per room),
// and it falls a level for each quiet dance_drop_minutes (dance-rules.mjs settleDance). Bag gifts (backpack.mjs) cost
// nothing and don't count. Phones get it in the LiveKit room metadata (rooms.mjs pushRoomMeta, field `dance`), and after
// each gift in that gift's packet (field `dance`), so a gift costs no metadata write unless the level moved.
//
//   dance: { level, coins, from, next, dropsAt, clip, scene } | null
//     from/next: the coins this level and the next one start at (next null at the top); dropsAt (server ms): when it falls
//     with no more gifts; clip/scene: the level's dance and picture on this server (the nearest lower level's when its
//     own isn't there yet, null with none).
//
//   GET  /api/dance                       → { on, tracks: [{ id, title, artist, seconds, bpm, url }], levels, dropMinutes }
//   GET|HEAD /api/fx/d/<name>             → a dance, a scene or a song that came with the server
//   GET  /api/admin/dance                 → { on, tracks, floors, limits }                                  (admin; panel)
//   POST /api/admin/dance/track { id?, title, artist?, url, seconds, size, bpm, beatMs?, enabled }          (admin; panel)
//        a song that came with the server: only its name, artist and enabled change
//   POST /api/admin/dance/track/remove { id }                                                               (admin; panel)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { HttpError, auth, clientIp, db, env, int, limit, ownUrl, readJson, text, tx } from './core.mjs';
import { BPM_MAX, BPM_MIN, DANCE_LEVELS, LOOP_BEATS, LOOP_BPM, danceRules, danceView, settleDance } from './dance-rules.mjs';
import { FX_PATH, mp4Duration, sendDiskFile } from './fx.mjs';
import { live } from './live-settings.mjs';
import { removeFiles, verifyUpload } from './media.mjs';
// music.mjs imports this file too; its function is only used inside a handler, after both have loaded.
import { dropFromQueues } from './music.mjs';
import { panelDetail } from './panel.mjs';
// rooms.mjs reaches this file through music.mjs; only used inside handlers.
import { pushRoomMeta } from './rooms.mjs';

// --- What came with the server ----------------------------------------------------------------------------------
/**
 * Our own songs: each a whole number of 16-beat loops and of seconds long (the room's clock counts seconds), so it goes
 * round without a gap and the dancers stay on the beat.
 */
export const READY = [
  { slug: 'gece-isiklari', title: 'Gece Işıkları', seconds: 120, bpm: 128 },
  { slug: 'sicak-kum', title: 'Sıcak Kum', seconds: 96, bpm: 100 },
  { slug: 'jole-disko', title: 'Jöle Disko', seconds: 112, bpm: 120 },
  { slug: 'neon-yagmuru', title: 'Neon Yağmuru', seconds: 120, bpm: 112 },
  { slug: 'seker-patlamasi', title: 'Şeker Patlaması', seconds: 96, bpm: 140 },
  { slug: 'bahar-halayi', title: 'Bahar Halayı', seconds: 128, bpm: 105 },
];
const READY_ARTIST = 'Similar Club';

const DIR = path.join(import.meta.dirname, 'fx', 'pist');
const TYPE = { mp4: 'video/mp4', mp3: 'audio/mpeg', jpg: 'image/jpeg', webp: 'image/webp' };
const NAME = /^[a-z0-9-]{1,64}\.(mp4|mp3|jpg|webp)$/;
/** Every file of ./fx/pist, read once: name → { file, size, v, type, ms }. */
let files = null;
function pist() {
  if (files) return files;
  files = new Map();
  let names = [];
  try {
    names = fs.readdirSync(DIR).filter((n) => NAME.test(n));
  } catch {
    // No floor files in this build: the floor still runs, with no dance to show.
  }
  for (const name of names) {
    const file = path.join(DIR, name);
    const buf = fs.readFileSync(file);
    const type = TYPE[name.split('.').pop()];
    files.set(name, { file, size: buf.length, v: crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12), type, ms: type === 'video/mp4' ? mp4Duration(buf) : 0 });
  }
  return files;
}
const fileUrl = (name) => `${FX_PATH}d/${name}?v=${pist().get(name).v}`;
/** GET or HEAD /api/fx/d/<name>. */
export function sendDanceFile(req, res, name) {
  sendDiskFile(req, res, NAME.test(name) ? pist().get(name) : undefined);
}

const levelsDown = (level) => Array.from({ length: level }, (_, i) => level - i);
const clipName = (level) => levelsDown(level).map((n) => `seviye-${n}.mp4`).find((n) => pist().has(n)) ?? null;
const sceneName = (level) =>
  levelsDown(level)
    .flatMap((n) => [`sahne-${n}.webp`, `sahne-${n}.jpg`])
    .find((n) => pist().has(n)) ?? null;
const stageOf = (level) => {
  const clip = clipName(level);
  const scene = sceneName(level);
  return { clip: clip && fileUrl(clip), scene: scene && fileUrl(scene) };
};
/** The catalog's `fx` rows (the dances a phone downloads once and keeps); an older app's filter refuses the /d/ address. */
export function danceFx() {
  if (!danceRules(live()).on) return [];
  return Array.from({ length: DANCE_LEVELS }, (_, i) => `seviye-${i + 1}.mp4`)
    .filter((n) => pist().has(n))
    .map((n) => ({ kind: 'dance', id: n.slice(0, -4), url: fileUrl(n), bytes: pist().get(n).size, ms: pist().get(n).ms }));
}

/** The server's own songs written into music_tracks (a name or switch staff changed stays). */
async function seedReady() {
  const here = READY.filter((t) => pist().has(`${t.slug}.mp3`));
  for (const t of here) {
    const name = `${t.slug}.mp3`;
    await db.query(
      `INSERT INTO music_tracks (owner, ready, title, artist, url, seconds, size, bpm) VALUES (NULL, $1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (ready) DO UPDATE SET url = EXCLUDED.url, seconds = EXCLUDED.seconds, size = EXCLUDED.size, bpm = EXCLUDED.bpm, removed_at = NULL`,
      [t.slug, t.title, READY_ARTIST, fileUrl(name), t.seconds, pist().get(name).size, t.bpm],
    );
  }
  // A song that left the server can't be played any more.
  await tx(async (c) => {
    const gone = await c.query('UPDATE music_tracks SET removed_at = now() WHERE ready IS NOT NULL AND removed_at IS NULL AND NOT (ready = ANY($1::text[])) RETURNING id', [here.map((t) => t.slug)]);
    if (gone.rowCount) await dropFromQueues(c, 'track_id = ANY($1::bigint[])', [gone.rows.map((x) => x.id)]);
  });
}

/** A song's address as a phone needs it: the server's own songs are kept without the server's name. */
export const readyUrl = (url) => (url.startsWith('/') ? `${ownUrl()}${url}` : url);

/** The ready-made track a room asks to dance to, kept as it is until the caller's transaction ends (before the room's lock). */
export async function readyTrack(c, id) {
  if (!danceRules(live()).on) throw new HttpError(403, 'Dans Pisti şu an kapalı');
  if (typeof id !== 'string' || !ID.test(id)) throw new HttpError(400, 'Geçersiz parça');
  const r = await c.query('SELECT id FROM music_tracks WHERE id = $1 AND owner IS NULL AND enabled AND removed_at IS NULL FOR SHARE', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Bu parça artık yok, başka bir parça seç');
  return id;
}
const ID = /^\d{1,18}$/;

// --- The level --------------------------------------------------------------------------------------------------
const rowOf = (r, now) => (r?.coins === null || r?.coins === undefined ? { coins: 0, last: now } : { coins: Number(r.coins), last: r.last_at.getTime() });
const shown = (s, rules) => {
  const v = danceView(s, rules);
  return { ...v, ...stageOf(v.level) };
};

/**
 * A paid send of `coins` in server room `roomId`, inside the gift's transaction (the room's row locked by bossGift): the
 * floor there grows while it plays. Never fails the gift: a savepoint. Answers { dance, up } (up: the level rose) for the
 * gift's packet, or null with no floor.
 */
export async function fuelDance(c, { roomId, coins }) {
  const rules = danceRules(live());
  if (!rules.on || !roomId || !(coins > 0)) return null;
  await c.query('SAVEPOINT room_dance');
  try {
    const r = (
      await c.query(
        `SELECT d.coins, d.last_at FROM rooms r
           JOIN room_music_queue q ON q.id = r.music_current
           JOIN music_tracks t ON t.id = q.track_id AND t.owner IS NULL
           LEFT JOIN room_dance d ON d.room_id = r.id
          WHERE r.id = $1 AND r.closed_at IS NULL AND r.video IS NULL AND r.music_started_at IS NOT NULL AND r.music_paused_at IS NULL`,
        [roomId],
      )
    ).rows[0];
    let out = null;
    if (r) {
      const now = Date.now();
      const before = settleDance(rowOf(r, now), now, rules);
      const after = { coins: before.coins + coins, last: now };
      await c.query(
        `INSERT INTO room_dance (room_id, coins, last_at) VALUES ($1, $2, to_timestamp($3::double precision / 1000))
         ON CONFLICT (room_id) DO UPDATE SET coins = EXCLUDED.coins, last_at = EXCLUDED.last_at`,
        [roomId, after.coins, now],
      );
      const dance = shown(after, rules);
      out = { dance, up: dance.level > danceView(before, rules).level };
    }
    await c.query('RELEASE SAVEPOINT room_dance');
    return out;
  } catch (e) {
    await c.query('ROLLBACK TO SAVEPOINT room_dance');
    console.error('room dance', roomId, String(e?.message ?? e).slice(0, 200));
    return null;
  }
}

/** After the gift is committed: the fall moves on; a new level goes into the room's metadata (who joins later sees it). */
export function danceGrew(roomId, { dance, up }) {
  armDrop(roomId, dance.dropsAt);
  if (up) void pushRoomMeta(roomId);
}

/** The room's floor now for its metadata (`music` as music.mjs roomMusic answers), or null: no floor. */
export async function danceState(roomId, music, video) {
  const rules = danceRules(live());
  if (!rules.on || video || music.startedAt === null || !music.tracks[0]?.bpm) {
    armDrop(roomId, null);
    return null;
  }
  const now = Date.now();
  const r = (await db.query('SELECT coins, last_at FROM room_dance WHERE room_id = $1', [roomId])).rows[0];
  const dance = shown(settleDance(rowOf(r, now), now, rules), rules);
  armDrop(roomId, dance.dropsAt);
  return dance;
}

/** LiveKit opened the room again (nobody was in it): its floor starts from nothing. */
export async function clearDance(roomId) {
  armDrop(roomId, null);
  await db.query('DELETE FROM room_dance WHERE room_id = $1', [roomId]);
}

// --- Falling, and settings that moved -----------------------------------------------------------------------------
// The level falls by itself as time passes; the phones are told at that moment (one timer a floor, moved by each gift).
const drops = new Map();
function armDrop(roomId, at) {
  clearTimeout(drops.get(roomId));
  drops.delete(roomId);
  if (!at || !env.LIVEKIT_API_URL) return;
  const t = setTimeout(
    () => {
      drops.delete(roomId);
      // Writes the new level and sets the next timer (danceState). A room LiveKit has closed needs none.
      pushRoomMeta(roomId).then(
        (ok) => !ok && armDrop(roomId, null),
        () => {},
      );
    },
    Math.max(0, at - Date.now()) + 250,
  );
  t.unref?.();
  drops.set(roomId, t);
}
/** The open rooms where a ready-made song is the one playing. */
const floors = async () =>
  (
    await db.query(
      `SELECT r.id FROM rooms r JOIN room_music_queue q ON q.id = r.music_current JOIN music_tracks t ON t.id = q.track_id AND t.owner IS NULL
        WHERE r.closed_at IS NULL`,
    )
  ).rows.map((x) => x.id);
const pushFloors = async () => {
  if (env.LIVEKIT_API_URL) for (const id of await floors()) await pushRoomMeta(id);
};
const SWEEP_MS = Number(env.DANCE_SWEEP_MS ?? 5_000);
let sweep = null;
let seen = '';
/** At start: the songs, the timers of the floors that were open, and a look for settings that moved. */
export async function startDance() {
  seen = JSON.stringify(danceRules(live()));
  setTimeout(() => void pushFloors().catch((e) => console.error('dance timers', e.message)), 10_000).unref();
  sweep = setInterval(() => {
    const now = JSON.stringify(danceRules(live()));
    if (now === seen) return;
    seen = now;
    // Opened or closed everywhere, or other goals: the rooms with a floor hear it at once.
    pushFloors().catch((e) => console.error('dance settings', e.message));
  }, SWEEP_MS);
  sweep.unref?.();
  // Last: the switch works even when the songs couldn't be written.
  await seedReady();
}
export function stopDance() {
  clearInterval(sweep);
  for (const t of drops.values()) clearTimeout(t);
  drops.clear();
}

// --- Routes -----------------------------------------------------------------------------------------------------
async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
const trackOut = (t) => ({ id: String(t.id), title: t.title, artist: t.artist ?? '', seconds: t.seconds, bpm: Number(t.bpm), beatMs: t.beat_ms, url: readyUrl(t.url) });
const adminOut = (t) => ({ ...trackOut(t), size: t.size, enabled: t.enabled, own: t.ready !== null, createdAt: t.created_at.toISOString() });
const plain = (t) => (t ? { title: t.title, artist: t.artist, url: t.url, seconds: t.seconds, bpm: Number(t.bpm), beatMs: t.beat_ms, enabled: t.enabled } : null);
const tracks = async (onlyEnabled) =>
  (await db.query(`SELECT * FROM music_tracks WHERE owner IS NULL AND removed_at IS NULL ${onlyEnabled ? 'AND enabled' : ''} ORDER BY id`)).rows;
const TRACKS_MAX = 100;
/** An uploaded song nothing uses any more: its file goes (never one of the server's own, nor one another row plays). */
async function dropFile(url) {
  if (url.startsWith('/') || (await db.query('SELECT 1 FROM music_tracks WHERE url = $1 AND removed_at IS NULL', [url])).rowCount) return;
  removeFiles([url]);
}

/** A track the team uploaded (media.mjs kind dancemusic), else a 400. */
function songUrl(v) {
  const base = (env.S3_PUBLIC_URL ?? '').replace(/\/$/, '');
  const dir = `${base}/dancemusic/`;
  if (!base || typeof v !== 'string' || v.length > 500 || !v.startsWith(dir) || !/^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,120}$/.test(v.slice(dir.length))) throw new HttpError(400, 'Geçersiz müzik dosyası');
  return v;
}
async function trackRow(c, id) {
  if (typeof id !== 'string' || !ID.test(id)) throw new HttpError(400, 'Geçersiz parça');
  const r = await c.query('SELECT * FROM music_tracks WHERE id = $1 AND owner IS NULL AND removed_at IS NULL FOR NO KEY UPDATE', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Parça bulunamadı');
  return r.rows[0];
}
const audit = (c, a, req, action, detail) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, NULL, $3, $4)', [a.id, action, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);

export const danceRoutes = {
  /** The songs a floor can be opened with, and the levels' goals, for the person choosing. */
  async 'GET /api/dance'(req) {
    await auth(req);
    const { on, at, dropMs } = danceRules(live());
    return {
      on,
      tracks: on ? (await tracks(true)).map(trackOut) : [],
      levels: at.map((coins, i) => ({ level: i + 1, coins })),
      dropMinutes: dropMs / 60_000,
    };
  },

  async 'GET /api/admin/dance'(req) {
    await admin(req);
    return {
      on: danceRules(live()).on,
      tracks: (await tracks(false)).map(adminOut),
      floors: (await floors()).length,
      limits: { bpmMin: BPM_MIN, bpmMax: BPM_MAX, secondsMin: 20, secondsMax: 1200, bytes: 20 * 1024 * 1024, tracks: TRACKS_MAX, loopBeats: LOOP_BEATS, loopBpm: LOOP_BPM },
    };
  },

  async 'POST /api/admin/dance/track'(req) {
    const a = await admin(req);
    limit(`dance-admin:${a.id}`, 60, 'Çok fazla kayıt, biraz bekle');
    const b = await readJson(req, 8192);
    const title = text(b.title, 1, 80, 'Parça adı');
    const artist = typeof b.artist === 'string' && b.artist.trim() ? text(b.artist, 1, 80, 'Sanatçı adı') : null;
    if (typeof b.enabled !== 'boolean') throw new HttpError(400, 'Parça açık ya da kapalı olmalı');
    // What a song of the team's holds besides its name; one that came with the server keeps its own.
    const song = () => {
      const url = songUrl(b.url);
      const seconds = int(b.seconds, 20, 1200);
      if (seconds === null) throw new HttpError(400, 'Parça 20 saniye ile 20 dakika arası olmalı');
      const size = int(b.size, 1, 20 * 1024 * 1024);
      if (size === null) throw new HttpError(400, 'Dosya en fazla 20 MB olabilir');
      const bpm = Math.round(Number(b.bpm) * 100) / 100;
      if (typeof b.bpm !== 'number' || !(bpm >= BPM_MIN && bpm <= BPM_MAX)) throw new HttpError(400, `Tempo (BPM) ${BPM_MIN} ile ${BPM_MAX} arası olmalı`);
      const beatMs = int(b.beatMs ?? 0, 0, 60_000);
      if (beatMs === null) throw new HttpError(400, 'İlk vuruş 0 ile 60.000 ms arası olmalı');
      return { url, seconds, size, bpm, beatMs };
    };
    if (b.id === undefined || b.id === null) {
      const s = song();
      await verifyUpload(s.url, 'dancemusic');
      const row = await tx(async (c) => {
        await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['dance_tracks']);
        const n = (await c.query('SELECT count(*)::int AS n FROM music_tracks WHERE owner IS NULL AND removed_at IS NULL')).rows[0].n;
        if (n >= TRACKS_MAX) throw new HttpError(409, `En fazla ${TRACKS_MAX} hazır parça olabilir; önce birini kaldırın`);
        const r = await c.query(
          'INSERT INTO music_tracks (owner, title, artist, url, seconds, size, bpm, beat_ms, enabled) VALUES (NULL,$1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
          [title, artist, s.url, s.seconds, s.size, s.bpm, s.beatMs, b.enabled],
        );
        await audit(c, a, req, 'dance.track', { track: String(r.rows[0].id), before: null, after: plain(r.rows[0]) });
        return r.rows[0];
      });
      return { track: adminOut(row) };
    }
    const at = await trackRow(db, b.id);
    const s = at.ready === null ? song() : { url: at.url, seconds: at.seconds, size: at.size, bpm: Number(at.bpm), beatMs: at.beat_ms };
    if (s.url !== at.url) await verifyUpload(s.url, 'dancemusic');
    const { row, before, rooms } = await tx(async (c) => {
      const before = await trackRow(c, b.id);
      const r = await c.query(
        'UPDATE music_tracks SET title = $2, artist = $3, url = $4, seconds = $5, size = $6, bpm = $7, beat_ms = $8, enabled = $9 WHERE id = $1 RETURNING *',
        [b.id, title, artist, s.url, s.seconds, s.size, s.bpm, s.beatMs, b.enabled],
      );
      await audit(c, a, req, 'dance.track', { track: b.id, before: plain(before), after: plain(r.rows[0]) });
      // Taken out of use: it stops in the rooms playing it, as one removed.
      const rooms = b.enabled ? (await c.query('SELECT DISTINCT room_id FROM room_music_queue WHERE track_id = $1', [b.id])).rows.map((x) => x.room_id) : await dropFromQueues(c, 'track_id = $1', [b.id]);
      return { row: r.rows[0], before, rooms };
    });
    if (before.url !== row.url) await dropFile(before.url);
    for (const id of rooms) await pushRoomMeta(id);
    return { track: adminOut(row) };
  },

  async 'POST /api/admin/dance/track/remove'(req) {
    const a = await admin(req);
    const b = await readJson(req, 1024);
    const { before, rooms } = await tx(async (c) => {
      const before = await trackRow(c, b.id);
      if (before.ready !== null) throw new HttpError(409, 'Uygulamayla gelen parça silinmez; kapatabilirsiniz');
      await c.query('UPDATE music_tracks SET removed_at = now(), enabled = false WHERE id = $1', [b.id]);
      await audit(c, a, req, 'dance.track.remove', { track: b.id, before: plain(before), after: null });
      return { before, rooms: await dropFromQueues(c, 'track_id = $1', [b.id]) };
    });
    await dropFile(before.url);
    for (const id of rooms) await pushRoomMeta(id);
    return { removed: true };
  },
};
