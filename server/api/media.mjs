// Photo and video uploads go straight from the phone to S3-compatible storage (Cloudflare R2, Backblaze B2,
// AWS S3…); the API only hands out a short-lived signed address, so big files never pass through it.
//
//   POST /api/media/upload-url { kind: 'avatar' | 'cover' | 'moment' | 'dm' | 'dmvoice' | 'album' | 'voice' | 'private' | 'notice' | 'evidence' | 'music' | 'ticket' | 'report' | 'roombg' | 'roomcover' | 'roombgart' | 'eventcover' | 'gifticon' | 'giftvideo' | 'giftsource' | 'stickerart' | 'shopframe' | 'markart' | 'intro' | 'dancemusic' | 'animsrc', contentType, size } → { uploadUrl, headers, publicUrl, expiresIn }
//
// The app PUTs the file to uploadUrl with exactly `headers` (type and size are signed, so a different file
// is refused by the storage), then saves publicUrl (e.g. PATCH /api/me { avatarUrl }).
// Settings in the server's .env: S3_ENDPOINT (https://<account>.r2.cloudflarestorage.com), S3_BUCKET,
// S3_REGION (R2: auto), S3_KEY, S3_SECRET, S3_PUBLIC_URL (the bucket's public https address or CDN domain).
//
//   GET /api/media/f/<key>   → the stored file itself (sendFile; no sign-in, as the storage's public address)
//
// Phones open a stored file here, not at the storage's public address: that host (r2.dev) can't be reached from
// some networks. S3_PUBLIC_URL/<key> stays the address kept in the database; what phones see and send is mapped
// in one place (core.mjs filesOut, filesIn).
//
// Files no longer used are deleted (removeFiles, removeUserFiles): an avatar replaced, a moment its author
// deletes, an album photo removed (profiles.mjs; the album's files are the rows of profile_photos, so anything that
// clears unused files must count those as used), a track taken out of a library, a removed notice, a room picture
// replaced, removed or past its term (room-decor.mjs), and every file of a deleted account (UK GDPR erasure). A moment staff take down keeps its photo, as the evidence an appeal is decided on.
// Without them uploads answer 503. 'notice' (a Similar Ekibi notice's picture, team.mjs) is for admins only;
// 'music' (a track for the room music, music.mjs) for people who have a room or run or play in one. 'ticket' (a
// support ticket's evidence photo, support.mjs) is never deleted while its ticket holds it, whatever asks.
// 'roombg' (an owner's own picture behind their room's stage) and 'roomcover' (a room's card picture), both
// room-decor.mjs, are for people who have an open room (a cover also for its Süper Yönetici); each stays while the
// room or its owner's decoration holds it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { FILE_PATH, HttpError, auth, db, env, limit, readJson, servedFiles } from './core.mjs';
import { rankStep } from './family-rules.mjs';
import { familyRulesOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';

const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'image/gif': 'gif', 'application/x-svga': 'svga', 'application/json': 'json' };
// What phones call the usual music files (the app names a file's type from its ending when the phone doesn't).
const AUDIO = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/flac': 'flac', 'audio/wav': 'wav', 'audio/x-wav': 'wav' };
const KINDS = {
  avatar: { types: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'], max: 5 * 1024 * 1024 },
  // Kapak resmi (PATCH /api/me coverUrl): a wide photo, shrunk by the app before it uploads (lib/live/profile).
  cover: { types: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'], max: 5 * 1024 * 1024 },
  // Photos only (the app posts no video). The app shrinks a photo before it uploads (lib/live/profile
  // uploadPhoto), so these caps only stop a file sent around the app.
  moment: { types: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'], max: 8 * 1024 * 1024 },
  // A photo in a chat (messages.mjs; who may send one is checked when the message is sent).
  dm: { types: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'], max: 8 * 1024 * 1024 },
  // A voice message in a chat (messages.mjs, Sesli mesaj): the phone's AAC recording, read back and checked (an MP4
  // sound file within dm_voice_seconds) when the message is sent. 3 minutes at the app's 64 kbit/s is about 1.5 MB.
  dmvoice: { types: ['audio/mp4', 'audio/x-m4a', 'audio/m4a'], max: 3 * 1024 * 1024 },
  // A profile album photo (profiles.mjs, at most ALBUM_MAX each), shrunk on the phone like a moment's.
  album: { types: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'], max: 8 * 1024 * 1024 },
  // Ses tanıtımı (voice-intro.mjs): the phone's AAC recording (.m4a), at most 15 seconds; the server reads it back and
  // checks it is one before the profile shows it. 15 s at the recorder's 128 kbit/s is about 240 KB.
  voice: { types: ['audio/mp4', 'audio/x-m4a', 'audio/m4a'], max: 1024 * 1024 },
  // Özel albüm (private-album.mjs): an approved agency streamer's photos others open with coins; shrunk on the phone
  // like an album photo, read back and checked there before anyone sees them.
  private: { types: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'], max: 8 * 1024 * 1024, may: albumStreamer, refused: 'Özel albüm ajanstaki onaylı yayıncılar içindir' },
  notice: { types: ['image/jpeg', 'image/png', 'image/webp'], max: 5 * 1024 * 1024, admin: true },
  // A sanction's screenshot (sanctions.mjs evidence, kind screenshot): staff pick the file in the panel (owners,
  // 21 Nov 2026: "kanıta ekran görüntüsü nasıl eklenecek?"). The evidence keeps its address.
  evidence: { types: ['image/jpeg', 'image/png', 'image/webp'], max: 8 * 1024 * 1024, admin: true },
  // Evidence on a support ticket (support.mjs): a screenshot, a receipt.
  ticket: { types: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'], max: 8 * 1024 * 1024 },
  // A report's screenshot (social.mjs POST /api/report, up to 3): kept while the report keeps its evidence.
  report: { types: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'], max: 8 * 1024 * 1024 },
  music: { types: Object.keys(AUDIO), max: 20 * 1024 * 1024, may: mayKeepMusic, refused: 'Müzik kütüphanesi oda sahibi, yönetici ve DJ’ler için' },
  // Room pictures (room-decor.mjs), cut to size on the phone first: the owner's own background (1080 × 1920) and the
  // room's card picture (800 × 800).
  roombg: { types: ['image/jpeg', 'image/png', 'image/webp'], max: 4 * 1024 * 1024, may: hasOpenRoom, refused: 'Özel süsleme açık bir odası olan oda sahipleri için' },
  roomcover: { types: ['image/jpeg', 'image/png', 'image/webp'], max: 2 * 1024 * 1024, may: mayChangeCover, refused: 'Oda kapağını oda sahibi veya Süper Yönetici değiştirebilir' },
  // Yönetim › Mağaza › Oda arka planı (room-bgs.mjs), admins only: a room background's picture, tall like the stage
  // (checked there from its bytes when it is saved). The company's file, like a notice's picture; phones load it.
  roombgart: { types: ['image/jpeg', 'image/png', 'image/webp'], max: 4 * 1024 * 1024, admin: true },
  // A family's cover (family-manage.mjs), cut to 1280 × 720 on the phone: for members whose rank may change the family.
  familycover: { types: ['image/jpeg', 'image/png', 'image/webp'], max: 2 * 1024 * 1024, may: mayEditFamily, refused: 'Aile kapağını ailenin yöneticileri değiştirebilir' },
  // The family chat's photos and voice notes (family-chat.mjs, Aile Faz 2): a member's; a voice note is read back and
  // checked (an MP4 sound file within the family's longest voice note) before the chat shows it.
  familychat: { types: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'], max: 8 * 1024 * 1024, may: inAFamily, refused: 'Aile sohbetine yalnız ailenin üyeleri fotoğraf gönderir' },
  familyvoice: { types: ['audio/mp4', 'audio/x-m4a', 'audio/m4a'], max: 3 * 1024 * 1024, may: inAFamily, refused: 'Aile sohbetine yalnız ailenin üyeleri sesli mesaj gönderir' },
  // An event's cover (events.mjs), cut to 1280 × 720 on the phone: for those who apply for events, the owner and the
  // Süper Yönetici of an open room (as with its cover).
  eventcover: { types: ['image/jpeg', 'image/png', 'image/webp'], max: 2 * 1024 * 1024, may: mayChangeCover, refused: 'Etkinlik kapağını oda sahibi veya Süper Yönetici yükler' },
  // Yönetim › Hediyeler (custom-gifts.mjs), admins only: a gift's icon (a transparent PNG or WebP), its ready stacked
  // video, or a transparent source the server turns into one (a WebM, a ProRes .mov or an SVGA animation). The
  // company's files, like a notice's picture.
  // An icon up to 10 MB: custom-gifts.mjs makes one over 1024 px or 1 MB smaller for phones.
  gifticon: { types: ['image/png', 'image/webp'], max: 10 * 1024 * 1024, admin: true },
  giftvideo: { types: ['video/mp4'], max: 12 * 1024 * 1024, admin: true },
  // A video source may be big (a ProRes 4444 .mov with alpha is about 100 MB for 10 s even at the app's 540 × 960);
  // an SVGA up to 350 MB (owners, 1 Dec 2026: a 261 MB one was refused): the converter reads it whole (tools/svga-to-fx.py; a 244 MB one peaked at 0.8 GB).
  giftsource: { types: ['video/webm', 'video/quicktime', 'application/x-svga'], max: 500 * 1024 * 1024, typeMax: { 'application/x-svga': 350 * 1024 * 1024 }, admin: true },
  // Yönetim › Emojiler (emoji.mjs), admins only: a sticker's picture, a transparent PNG or WebP or a Lottie animation
  // (its JSON, pictures inside it).
  stickerart: { types: ['image/png', 'image/webp', 'application/json'], max: 1024 * 1024, admin: true },
  // Yönetim › Mağaza (shop-items.mjs), admins only: a profile frame's picture, a transparent PNG or WebP drawn around
  // the photo. An entry effect's video comes as a gift video does (giftvideo, giftsource).
  shopframe: { types: ['image/png', 'image/webp'], max: 10 * 1024 * 1024, admin: true },
  // Hediyeler › İz türleri (mark-kinds.mjs), admins only: a profile mark kind's overlay, a still transparent PNG or WebP
  // drawn over the photo (checked there pixel by pixel, made at most 512 px and 300 KB for phones). Up to 10 MB, as a
  // gift icon: the owners' designers hand over large PNGs (2 MB was too little, 20 Nov 2026), and phones never get it.
  markart: { types: ['image/png', 'image/webp'], max: 10 * 1024 * 1024, admin: true },
  // Duyuru ve etkinlik › Açılış Ekranı (intro-screens.mjs), admins only: a full-screen event poster, tall like a phone
  // screen (checked there from its bytes). The company's file, like a notice's picture; phones load it at start.
  intro: { types: ['image/jpeg', 'image/png', 'image/webp'], max: 5 * 1024 * 1024, admin: true },
  // Dans Pisti (dance.mjs), admins only: a ready-made track for the rooms' floors (music the company may play in public).
  dancemusic: { types: Object.keys(AUDIO), max: 20 * 1024 * 1024, admin: true },
  // Rütbe hareketli görselleri (anim-media.mjs): a short video or GIF the server turns into a small animated WebP (a
  // profile photo, a room's cover), for people whose Rütbe gives one of them now. Only the way in: the server reads it
  // back, checks its bytes, converts it and deletes it. What it makes is stored as 'animavatar' / 'animcover', which no
  // phone may upload.
  animsrc: { types: ['video/mp4', 'video/quicktime', 'video/webm', 'image/gif'], max: 40 * 1024 * 1024, may: mayAnimate, refused: 'Hareketli görsel rütbe ayrıcalığıdır: Rütbe Ayrıcalıklarım’dan bakabilirsin' },
};
/** The largest file of a kind, in bytes; of one type of it when that type has its own (custom-gifts.mjs shows them). */
export const kindMax = (kind, type) => KINDS[kind]?.typeMax?.[type] ?? KINDS[kind]?.max ?? 0;
const mbOf = (n) => (n / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
const tooBig = (max, size) => new HttpError(400, `Dosya en fazla ${mbOf(max)} MB olabilir${size ? ` (bu ${mbOf(size)} MB)` : ''}`);
const EXPIRES = 10 * 60;

/** Whether `uid` may keep a music library (music.mjs): they have a room, or run one or play in one. */
export async function mayKeepMusic(uid) {
  const r = await db.query(
    `SELECT EXISTS (SELECT 1 FROM rooms WHERE owner = $1) OR EXISTS (SELECT 1 FROM room_admins WHERE user_id = $1)
            OR EXISTS (SELECT 1 FROM room_djs WHERE user_id = $1) AS ok`,
    [uid],
  );
  return r.rows[0].ok;
}

/** Whether `uid` may keep an Özel albüm: a streamer in an approved agency with an approved contract (private-album.mjs). */
async function albumStreamer(uid) {
  const r = await db.query(
    `SELECT 1 FROM agency_streamers s JOIN agencies a ON a.id = s.agency_id
      WHERE s.streamer_id = $1 AND s.ended_at IS NULL AND s.contract = 'approved' AND a.status = 'approved' LIMIT 1`,
    [uid],
  );
  return r.rowCount > 0;
}

/** Whether `uid`'s Rütbe gives them an animated profile photo or room cover now (rank-privileges.mjs; imported here
 *  when asked, as that module reads this one's neighbours). */
async function mayAnimate(uid) {
  const { privilegeOf } = await import('./rank-privileges.mjs');
  for (const key of ['RANK_ANIMATED_AVATAR', 'RANK_DYNAMIC_ROOM_COVER']) if ((await privilegeOf(db, uid, key)).available) return true;
  return false;
}

/** Whether `uid` has an open room of their own (an owner's own background, room-decor.mjs). */
async function hasOpenRoom(uid) {
  return (await db.query('SELECT 1 FROM rooms WHERE owner = $1 AND closed_at IS NULL', [uid])).rowCount > 0;
}
/** Whether `uid` is in an open family (the family chat's photos and voice notes). */
async function inAFamily(uid) {
  return (await db.query('SELECT 1 FROM family_members fm JOIN families f ON f.id = fm.family_id AND f.closed_at IS NULL WHERE fm.user_id = $1', [uid])).rowCount > 0;
}
/** Whether `uid`'s rank may change their family (Canlı ayarlar › Aile yetkileri › Aileyi düzenleme; family-manage.mjs). */
async function mayEditFamily(uid) {
  const m = (await db.query('SELECT fm.rank FROM family_members fm JOIN families f ON f.id = fm.family_id AND f.closed_at IS NULL WHERE fm.user_id = $1', [uid])).rows[0];
  return !!m && rankStep(m.rank) <= familyRulesOf(live()).perms.profile;
}
/** Whether `uid` may change some open room's cover or its events': its owner or a Süper Yönetici of it (room-decor.mjs, events.mjs). */
async function mayChangeCover(uid) {
  if (await hasOpenRoom(uid)) return true;
  return (await db.query('SELECT 1 FROM room_admins a JOIN rooms r ON r.id = a.room_id WHERE a.user_id = $1 AND a.super AND r.closed_at IS NULL LIMIT 1', [uid])).rowCount > 0;
}

const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();
const hex = (s) => crypto.createHash('sha256').update(s).digest('hex');
/** RFC 3986 encoding, as SigV4 wants it. */
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * An AWS Signature V4 presigned URL (query-string auth, unsigned payload). `headers` are signed too and must
 * be sent as given; `host` always is.
 */
export function presign({ method, url, region, accessKey, secretKey, expires, headers = {}, query: extra = {}, now = new Date() }) {
  const u = new URL(url);
  const date = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = date.slice(0, 8);
  const scope = `${day}/${region}/s3/aws4_request`;
  const all = Object.fromEntries(Object.entries({ host: u.host, ...headers }).map(([k, v]) => [k.toLowerCase(), String(v).trim()]));
  const names = Object.keys(all).sort();
  const query = {
    ...extra,
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${accessKey}/${scope}`,
    'X-Amz-Date': date,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': names.join(';'),
  };
  const qs = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(query[k])}`).join('&');
  const path = u.pathname.split('/').map((p) => enc(decodeURIComponent(p))).join('/');
  const canonical = [method, path, qs, names.map((n) => `${n}:${all[n]}\n`).join(''), names.join(';'), 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', date, scope, hex(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${secretKey}`, day), region), 's3'), 'aws4_request');
  const signature = crypto.createHmac('sha256', key).update(toSign).digest('hex');
  return `${u.origin}${path}?${qs}&X-Amz-Signature=${signature}`;
}

export const storageOn = () => !!(env.S3_ENDPOINT && env.S3_BUCKET && env.S3_KEY && env.S3_SECRET && env.S3_PUBLIC_URL);
/**
 * The storage's API address: S3_ENDPOINT without a trailing slash, and without the bucket's name when it was left
 * at the end (Cloudflare's "S3 API" line shows it there). Kept, it would put every file one folder too deep, where
 * the public address can't find it.
 */
export function endpointOf(e = env) {
  const base = String(e.S3_ENDPOINT ?? '').trim().replace(/\/+$/, '');
  const bucket = String(e.S3_BUCKET ?? '').trim();
  return bucket && base.endsWith(`/${bucket}`) ? base.slice(0, -(bucket.length + 1)) : base;
}
/** A signed request to the bucket: `key` '' is the bucket itself (listing). */
const signed = (method, key, query = {}) =>
  presign({
    method,
    url: `${endpointOf()}/${env.S3_BUCKET}${key ? `/${key}` : ''}`,
    region: env.S3_REGION ?? 'auto',
    accessKey: env.S3_KEY,
    secretKey: env.S3_SECRET,
    expires: 60,
    query,
  });
const FILE_KEY = /^(avatar|cover|moment|dm|dmvoice|album|voice|private|notice|evidence|music|ticket|report|roombg|roomcover|roombgart|eventcover|familycover|familychat|familyvoice|gifticon|giftvideo|giftsource|stickerart|shopframe|markart|intro|dancemusic|animsrc|animavatar|animcover)\/[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,80}$/;

/** The storage key of one of our files from its public address (kind/<uploader>/<name>), else null. With
 *  `owner`, only a file that person uploaded. */
export function keyOf(url, owner) {
  const base = (env.S3_PUBLIC_URL ?? '').replace(/\/$/, '');
  if (!base || typeof url !== 'string' || !url.startsWith(`${base}/`)) return null;
  const key = url.slice(base.length + 1);
  if (!FILE_KEY.test(key)) return null;
  return owner && key.split('/')[1] !== owner ? null : key;
}
/** The address a stored key is kept under in the database (S3_PUBLIC_URL/<key>; phones get it at this server). */
export const storedUrl = (key) => `${String(env.S3_PUBLIC_URL ?? '').replace(/\/+$/, '')}/${key}`;
const megabytes = (n) => (n / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
const unreachable = () => new HttpError(502, 'Depoya şu an ulaşılamıyor, biraz sonra tekrar dene');
/**
 * Whether the storage keeps a file with a Content-Encoding (gzip, br …). The upload address doesn't sign one, so a
 * made-up client can name it; the app never does. fetch inflates such a file as it reads it, without a bound, so it
 * is refused where it is used (verifyUpload), never read (readStored) and never sent (sendFile).
 */
const encoded = (res) => !['', 'identity'].includes((res.headers.get('content-encoding') ?? '').trim().toLowerCase());
const PACKED = () => new HttpError(400, 'Sıkıştırılmış dosya yüklenemez; dosyayı uygulamadan yeniden yükleyip tekrar dene');

/**
 * A stored file's bytes, read with a signed request (custom-gifts.mjs checks an icon or a video this way): a file
 * that isn't there is a 400, one over `max` bytes a 400 before it is read, a storage that can't be reached a 502.
 */
export async function readStored(key, max) {
  let res;
  try {
    res = await fetch(signed('GET', key), { signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    console.error('storage read failed', e?.cause?.code ?? e?.name);
    throw unreachable();
  }
  const length = Number(res.headers.get('content-length') ?? NaN);
  const packed = encoded(res);
  if (!res.ok || length > max || packed) await res.body?.cancel().catch(() => {});
  if (res.status === 404) throw new HttpError(400, 'Dosya yüklenmemiş, tekrar dene');
  if (!res.ok) {
    console.error('storage read', res.status);
    throw unreachable();
  }
  // fetch would inflate it (1 MB of gzip or brotli can hold gigabytes): never read.
  if (packed) throw PACKED();
  if (length > max) throw new HttpError(400, `Dosya en fazla ${megabytes(max)} MB olabilir`);
  // Counted as it comes: never more than `max` bytes held, whatever length the storage named.
  const parts = [];
  let n = 0;
  for await (const chunk of res.body ?? []) {
    n += chunk.length;
    if (n > max) throw new HttpError(400, `Dosya en fazla ${megabytes(max)} MB olabilir`);
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

/** A stored file written to `file` on this machine as it comes (a big video never sits in memory); throws past `max` bytes. */
export async function downloadStored(key, file, max) {
  const res = await fetch(signed('GET', key), { signal: AbortSignal.timeout(600_000) });
  if (!res.ok || !res.body) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`storage read ${res.status}`);
  }
  let n = 0;
  const guard = new Transform({
    transform(chunk, _enc, done) {
      n += chunk.length;
      done(n > max ? new Error('larger than allowed') : null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body), guard, fs.createWriteStream(file));
  return n;
}

/** A new storage key for a `kind` file of `uid`: not guessable, grouped by person (an account's files are found and
 *  removed together), ending as its type says. */
const newKey = (kind, uid, type) => `${kind}/${uid}/${Date.now().toString(36)}-${crypto.randomBytes(9).toString('base64url')}.${TYPES[type] ?? AUDIO[type]}`;

/**
 * A file on disk put in the storage as a `kind` file of `uid`, held to the kind's types and size like an upload
 * (custom-gifts.mjs: a gift's file fetched from a link). Streamed with its length; resolves with its stored address.
 */
export async function storeFile(kind, uid, file, type) {
  const k = KINDS[kind];
  if (!k || !k.types.includes(type)) throw new HttpError(400, 'Bu dosya türü yüklenemez');
  const size = (await fs.promises.stat(file)).size;
  if (size < 1 || size > kindMax(kind, type)) throw tooBig(kindMax(kind, type), size);
  if (!storageOn()) throw new HttpError(503, 'Dosya deposu ayarlı değil');
  const key = newKey(kind, uid, type);
  const url = presign({
    method: 'PUT',
    url: `${endpointOf()}/${env.S3_BUCKET}/${key}`,
    region: env.S3_REGION ?? 'auto',
    accessKey: env.S3_KEY,
    secretKey: env.S3_SECRET,
    expires: 300,
    headers: { 'content-length': String(size) },
  });
  let res;
  try {
    res = await fetch(url, {
      method: 'PUT',
      headers: { 'content-type': type, 'content-length': String(size) },
      body: Readable.toWeb(fs.createReadStream(file)),
      duplex: 'half',
      signal: AbortSignal.timeout(600_000),
    });
  } catch {
    throw unreachable();
  }
  await res.body?.cancel().catch(() => {});
  if (!res.ok) throw unreachable();
  return storedUrl(key);
}

/** Puts `body` (a Buffer) in the storage under `key` with a signed PUT; resolves with its stored address. */
export async function writeStored(key, body, type) {
  const url = presign({
    method: 'PUT',
    url: `${endpointOf()}/${env.S3_BUCKET}/${key}`,
    region: env.S3_REGION ?? 'auto',
    accessKey: env.S3_KEY,
    secretKey: env.S3_SECRET,
    expires: 60,
    headers: { 'content-length': String(body.length) },
  });
  const res = await fetch(url, { method: 'PUT', headers: { 'content-type': type }, body, signal: AbortSignal.timeout(120_000) });
  await res.body?.cancel().catch(() => {});
  if (!res.ok) throw new Error(`storage write ${res.status}`);
  return storedUrl(key);
}

/** What a stored file is sent as: by its ending (which the upload route chose), never by what its uploader said. */
const SENT_AS = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', gif: 'image/gif', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac', wav: 'audio/wav', json: 'application/json' };

/** Passes on exactly `n` bytes; more or fewer is an error, so an answer never holds other bytes than it announced. */
const exactly = (n) => {
  let left = n;
  return new Transform({
    transform(chunk, _enc, done) {
      left -= chunk.length;
      done(left < 0 ? new Error('longer than announced') : null, chunk);
    },
    flush(done) {
      done(left > 0 ? new Error('shorter than announced') : null);
    },
  });
};

/**
 * A stored file sent from here (GET or HEAD /api/media/f/<key>): read from the storage with a signed request and
 * passed on as it comes, so a big track never sits in memory. A `Range` goes through (the music player asks for
 * parts). A file never changes under its key, so phones may keep it for good. It goes out as the type of its
 * ending and as nothing a browser would run: the files are people's uploads, and this is the API's own address.
 * No sign-in, as at the storage's public address: a key can't be guessed (so it is never written to a log).
 * `cache`: another Cache-Control (thumbs.mjs: the whole file sent in place of a small copy that isn't there yet).
 */
export async function sendFile(req, res, key, { cache = 'public, max-age=31536000, immutable' } = {}) {
  const plain = (code, text) => void res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end(text);
  if (!storageOn() || !FILE_KEY.test(key)) return plain(404, 'Bulunamadı');
  const method = req.method === 'HEAD' ? 'HEAD' : 'GET';
  const headers = {};
  if (typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/.test(req.headers.range)) headers.range = req.headers.range;
  // The phone going away stops the read; a storage that doesn't answer in 15 s is given up on.
  const stop = new AbortController();
  res.on('close', () => stop.abort());
  const slow = setTimeout(() => stop.abort(), 15_000);
  let up;
  try {
    up = await fetch(signed(method, key), { method, headers, redirect: 'manual', signal: stop.signal });
  } catch (e) {
    if (res.destroyed) return;
    console.error('file read failed', e?.cause?.code ?? e?.name);
    return plain(502, 'Dosya şu an açılamıyor');
  } finally {
    clearTimeout(slow);
  }
  if (up.status !== 200 && up.status !== 206 && up.status !== 416) {
    await up.body?.cancel().catch(() => {});
    if (up.status === 404) return plain(404, 'Bulunamadı');
    console.error('file read', up.status);
    return plain(502, 'Dosya şu an açılamıyor');
  }
  // Read inflated here it would go out without a bound (a 5 MB avatar as gigabytes to every phone): not sent.
  if (encoded(up)) {
    await up.body?.cancel().catch(() => {});
    return plain(404, 'Bulunamadı');
  }
  const out = {
    'Content-Type': SENT_AS[key.split('.').pop()] ?? 'application/octet-stream',
    'Cache-Control': cache,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': 'cross-origin',
  };
  const length = up.headers.get('content-length');
  if (length !== null) out['content-length'] = length;
  for (const h of ['content-range', 'etag', 'last-modified']) {
    const v = up.headers.get(h);
    if (v) out[h] = v;
  }
  res.writeHead(up.status, out);
  if (method === 'HEAD' || !up.body) return void res.end();
  // The phone leaving mid-file or the storage cutting off ends the answer where it is, connection and all.
  const body = Readable.fromWeb(up.body);
  try {
    await (length === null ? pipeline(body, res) : pipeline(body, exactly(Number(length)), res));
  } catch {
    res.destroy();
  }
}

/** `fn(keys)` after files are deleted from the storage (thumbs.mjs lets their small copies go). */
export const onFilesRemoved = (fn) => void removedListeners.push(fn);
const removedListeners = [];
async function deleteKeys(keys) {
  for (const key of keys) {
    // A file a moderation decision points at stays: an appeal is decided on it.
    if ((await db.query('SELECT 1 FROM moderation_evidence WHERE position($1 in content) > 0 LIMIT 1', [key])).rowCount) continue;
    // A reported chat photo stays while its report keeps the copy (admin.mjs sweepReportEvidence lets it go).
    // (report_chats: the last messages between a reporter and the person they reported, the same rule.)
    if (key.startsWith('dm/') && (await db.query('SELECT 1 FROM report_messages WHERE position($1 in image_url) > 0 UNION ALL SELECT 1 FROM report_chats WHERE position($1 in image_url) > 0 LIMIT 1', [key])).rowCount) continue;
    if (key.startsWith('dmvoice/') && (await db.query('SELECT 1 FROM report_messages WHERE position($1 in voice_url) > 0 UNION ALL SELECT 1 FROM report_chats WHERE position($1 in voice_url) > 0 LIMIT 1', [key])).rowCount) continue;
    // A report's screenshot stays while the report keeps it (admin.mjs sweepReportEvidence lets it go).
    if (key.startsWith('report/') && (await db.query('SELECT 1 FROM report_photos WHERE position($1 in url) > 0 LIMIT 1', [key])).rowCount) continue;
    // A ticket's evidence stays while the ticket does (support.mjs deletes the ticket first when it goes).
    if (key.startsWith('ticket/') && (await db.query('SELECT 1 FROM support_tickets t WHERE EXISTS (SELECT 1 FROM unnest(t.photos) p WHERE position($1 in p) > 0) LIMIT 1', [key])).rowCount) continue;
    // An album photo stays while the album holds it (profiles.mjs removes the row first), even if it was also the avatar.
    if (key.startsWith('album/') && (await db.query('SELECT 1 FROM profile_photos WHERE position($1 in url) > 0 LIMIT 1', [key])).rowCount) continue;
    // A room's own background and its card picture stay while they are in use (room-decor.mjs clears the row first).
    if (key.startsWith('roombg/') && (await db.query('SELECT 1 FROM room_decor WHERE position($1 in custom_url) > 0 LIMIT 1', [key])).rowCount) continue;
    if (key.startsWith('roomcover/') && (await db.query('SELECT 1 FROM rooms WHERE position($1 in cover_url) > 0 LIMIT 1', [key])).rowCount) continue;
    // Rütbe hareketli görselleri (rank-media.mjs, room-decor.mjs): kept while a profile or a room holds them.
    // (Their own partial indexes find the address.)
    if (key.startsWith('animavatar/') && (await db.query('SELECT 1 FROM users WHERE avatar_anim_url = $1 LIMIT 1', [storedUrl(key)])).rowCount) continue;
    if (key.startsWith('animcover/') && (await db.query('SELECT 1 FROM rooms WHERE cover_anim_url = $1 LIMIT 1', [storedUrl(key)])).rowCount) continue;
    // A gift's icon, video, source or refused video's preview stays while a gift that isn't deleted holds it
    // (custom-gifts.mjs clears it first). concat_ws skips the empty ones: an app's own gift changed by staff may have
    // no icon of its own, and a plain || would make the whole text null.
    // A Şanslı package's (lucky-art.mjs) the same way: the panel may give one file to both.
    const giftFiles = `SELECT 1 FROM custom_gifts WHERE deleted_at IS NULL AND position($1 in concat_ws(' ', icon_url, video_url, job_source, job_preview)) > 0
                       UNION ALL SELECT 1 FROM gift_openings WHERE position($1 in concat_ws(' ', video_url, job_source, job_preview)) > 0
                       UNION ALL SELECT 1 FROM lucky_art WHERE position($1 in concat_ws(' ', icon_url, video_url, job_source, job_preview)) > 0 LIMIT 1`;
    if (key.startsWith('gift') && (await db.query(giftFiles, [key])).rowCount) continue;
    const res = await fetch(signed('DELETE', key), { method: 'DELETE', signal: AbortSignal.timeout(10_000) });
    // 404: already gone, which is what was wanted.
    if (!res.ok && res.status !== 404) console.error('storage delete', res.status);
    else for (const fn of removedListeners) await fn([key]);
  }
}

/**
 * An uploaded file checked where it is used (an avatar set, a moment posted, a chat photo sent, a notice, a track):
 * it must be in the storage, no bigger than its kind allows and of an allowed type (or none the phone could name).
 * The upload address binds the size but not the type (see the upload route), so this is where the type is held
 * (and the size again): a file outside them is deleted and refused. A storage that can't be reached lets it through (the person isn't blocked by our outage).
 * UPLOAD_VERIFY=0 turns it off (tests whose storage is a stand-in address).
 */
export async function verifyUpload(url, kind) {
  const key = keyOf(url);
  const k = KINDS[kind];
  if (!key || !k || !storageOn() || env.UPLOAD_VERIFY === '0') return;
  let res;
  try {
    res = await fetch(signed('HEAD', key), { method: 'HEAD', signal: AbortSignal.timeout(5_000) });
  } catch (e) {
    console.error('upload check failed', e?.cause?.code ?? e?.name);
    return;
  }
  if (res.status === 404) throw new HttpError(400, 'Dosya yüklenmemiş, tekrar dene');
  if (!res.ok) {
    console.error('upload check', res.status);
    return;
  }
  if (encoded(res)) {
    later('storage delete failed', () => deleteKeys([key]));
    throw PACKED();
  }
  const size = Number(res.headers.get('content-length') ?? 0);
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const typeOk = !type || type === 'application/octet-stream' || k.types.includes(type);
  const max = kindMax(kind, key.endsWith('.svga') ? 'application/x-svga' : type);
  if (size <= max && typeOk) return;
  later('storage delete failed', () => deleteKeys([key]));
  if (typeOk) throw tooBig(max, size);
  throw new HttpError(400, 'Bu dosya türü yüklenemez');
}

/** Every key under `prefix` (ListObjectsV2, a page of up to 1000 at a time). */
async function listKeys(prefix) {
  const keys = [];
  let token = null;
  do {
    const res = await fetch(signed('GET', '', { 'list-type': '2', prefix, ...(token ? { 'continuation-token': token } : {}) }), { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`storage list ${res.status}`);
    const xml = await res.text();
    const unxml = (v) => v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    for (const m of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) keys.push(unxml(m[1]));
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? unxml(xml.match(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/)?.[1] ?? '') || null : null;
  } while (token);
  return keys;
}

/** Done after the request that caused it, never failing it: storage being slow or down only leaves files. */
const later = (what, fn) => {
  const p = fn().catch((e) => console.error(what, String(e).slice(0, 200)));
  pending.add(p);
  p.finally(() => pending.delete(p));
};
const pending = new Set();
/** Waits for the deletions started so far (tests). */
export const storageSettled = () => Promise.all([...pending]);

/** Deletes the files at these public addresses that are ours (with `owner`, only that person's). */
export function removeFiles(urls, owner) {
  const keys = [...new Set(urls.map((u) => keyOf(u, owner)).filter(Boolean))];
  if (keys.length && storageOn()) later('storage delete failed', () => deleteKeys(keys));
}

/** Deletes every file a deleted account uploaded (its avatars, moment, chat and album photos, voice clips, music, ticket
 *  evidence, report screenshots no report still holds, room pictures, family chat photos and voice notes). A notice's picture stays: it is the company's, whoever put it up. */
export function removeUserFiles(uid) {
  if (!storageOn() || !/^[0-9a-f-]{36}$/.test(String(uid))) return;
  later('storage erase failed', async () => {
    for (const kind of ['avatar', 'cover', 'moment', 'dm', 'dmvoice', 'album', 'voice', 'private', 'music', 'ticket', 'report', 'roombg', 'roomcover', 'eventcover', 'familychat', 'familyvoice', 'animsrc', 'animavatar', 'animcover']) await deleteKeys(await listKeys(`${kind}/${uid}/`));
  });
}

/** What looks wrong in the storage settings `e`, by shape only (length and form, never a value). */
export function storageNotes(e = env) {
  const notes = [];
  let host;
  try {
    const u = new URL(endpointOf(e));
    host = u.hostname;
    if (u.pathname.replace(/\/$/, '') !== '') notes.push('S3_ENDPOINT sonunda fazladan yol var (yalnızca https://….r2.cloudflarestorage.com olmalı)');
  } catch {
    return ['S3_ENDPOINT bir adres değil'];
  }
  if (!/^https:\/\/[^/]+/.test(e.S3_PUBLIC_URL)) notes.push('S3_PUBLIC_URL https:// ile başlamıyor');
  if (/r2\.cloudflarestorage/.test(e.S3_PUBLIC_URL)) notes.push('S3_PUBLIC_URL depo adresi olmuş: açık adres (https://pub-….r2.dev) olmalı');
  // The shapes Cloudflare's R2 token page gives.
  const r2 = /\.r2\.dev$/.test(host) || /\.r2\.cloudflarestorage\.com$/.test(host) || /r2\.dev|cloudflare/.test(e.S3_PUBLIC_URL);
  if (/\.r2\.dev$/.test(host)) notes.push('S3_ENDPOINT açık adres (r2.dev) olmuş: ….r2.cloudflarestorage.com olmalı');
  else if (r2 && !/\.r2\.cloudflarestorage\.com$/.test(host)) notes.push('S3_ENDPOINT bir R2 adresi değil: ….r2.cloudflarestorage.com olmalı');
  if (r2 && !/^[0-9a-f]{32}$/.test(e.S3_KEY)) notes.push(`S3_KEY bir Access Key ID'ye benzemiyor (32 karakter olmalı, ${e.S3_KEY.length})`);
  if (r2 && !/^[0-9a-f]{64}$/.test(e.S3_SECRET)) notes.push(`S3_SECRET bir Secret Access Key'e benzemiyor (64 karakter olmalı, ${e.S3_SECRET.length})`);
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(e.S3_BUCKET)) notes.push('S3_BUCKET bir kova adı değil (küçük harf, rakam ve - olmalı)');
  return notes;
}

/**
 * The storage settings checked end to end (run after a deploy, server.yml): a small file put exactly the way the
 * phone puts a photo, read back through the storage's public address and through this server (the way phones open
 * it: "uygulama adresi", when this server's address is known), then deleted. The answer holds only status codes,
 * the storage's error code (SignatureDoesNotMatch, NoSuchBucket…) and storageNotes, never a setting's value, so it
 * can go in a log.
 */
export async function storageCheck() {
  const missing = ['S3_ENDPOINT', 'S3_BUCKET', 'S3_KEY', 'S3_SECRET', 'S3_PUBLIC_URL'].filter((k) => !env[k]);
  if (missing.length) return `kapalı: ${missing.join(', ')} yok`;
  const notes = storageNotes();
  if (notes[0] === 'S3_ENDPOINT bir adres değil') return notes[0];
  // A key shaped like a real one (under a person who can't exist), so the phones' way to it can be tried too.
  const key = `notice/00000000-0000-0000-0000-000000000000/depo-denetimi-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}.txt`;
  const body = 'similar storage check';
  const headers = { 'content-type': 'text/plain' };
  const signal = () => AbortSignal.timeout(10_000);
  const codeOf = async (res) => `${res.status}${/<Code>([^<]{1,60})<\/Code>/.exec(await res.text().catch(() => ''))?.[1]?.replace(/^/, ' ') ?? ''}`;
  const failed = (step, e) => `${step} bağlanamadı (${e?.cause?.code ?? e?.name ?? 'hata'})`;
  const out = [];
  let put;
  try {
    const url = presign({ method: 'PUT', url: `${endpointOf()}/${env.S3_BUCKET}/${key}`, region: env.S3_REGION ?? 'auto', accessKey: env.S3_KEY, secretKey: env.S3_SECRET, expires: 60, headers: { 'content-length': String(Buffer.byteLength(body)) } });
    put = await fetch(url, { method: 'PUT', headers, body, signal: signal() });
    out.push(`yükleme ${await codeOf(put)}`);
  } catch (e) {
    out.push(failed('yükleme', e));
  }
  if (put?.ok) {
    try {
      out.push(`açık adres ${(await fetch(`${env.S3_PUBLIC_URL.replace(/\/$/, '')}/${key}`, { signal: signal() })).status}`);
    } catch (e) {
      out.push(failed('açık adres', e));
    }
    // The way phones open it: through this server (the running API on this machine), and the same bytes back.
    if (servedFiles()) {
      try {
        const got = await fetch(`http://127.0.0.1:${Number(env.API_PORT ?? 7890)}${FILE_PATH}${key}`, { signal: signal() });
        const same = got.ok && (await got.text()) === body;
        out.push(`uygulama adresi ${got.status}${got.ok && !same ? ' (içerik farklı)' : ''}`);
      } catch (e) {
        out.push(failed('uygulama adresi', e));
      }
    }
    // An upload address writes once (the upload route): over a file that is there, the storage must answer 412.
    try {
      const once = { 'content-length': String(Buffer.byteLength(body)), 'if-none-match': '*' };
      const url = presign({ method: 'PUT', url: `${endpointOf()}/${env.S3_BUCKET}/${key}`, region: env.S3_REGION ?? 'auto', accessKey: env.S3_KEY, secretKey: env.S3_SECRET, expires: 60, headers: once });
      out.push(`tek yazım ${await codeOf(await fetch(url, { method: 'PUT', headers: { ...headers, 'if-none-match': '*' }, body, signal: signal() }))}`);
    } catch (e) {
      out.push(failed('tek yazım', e));
    }
    try {
      out.push(`silme ${await codeOf(await fetch(signed('DELETE', key), { method: 'DELETE', signal: signal() }))}`);
    } catch (e) {
      out.push(failed('silme', e));
    }
  }
  return [...out, ...notes].join(', ');
}

/**
 * Bytes a person (not staff) may ask upload addresses for in a day (UTC): UPLOAD_DAILY_MB (200; 0 = no cap). An
 * address binds its size, so this bounds what one account can put in the storage, used or not (an address nobody
 * uses is never checked or deleted). In memory, like the per-minute limit.
 */
const DAILY_BYTES = Number(env.UPLOAD_DAILY_MB ?? 200) * 1024 * 1024;
const daily = new Map();
function spendDaily(uid, size) {
  if (!(DAILY_BYTES > 0)) return;
  const day = new Date().toISOString().slice(0, 10);
  if (daily.size > 50_000) for (const [id, d] of daily) if (d.day !== day) daily.delete(id);
  const used = daily.get(uid)?.day === day ? daily.get(uid).bytes : 0;
  if (used + size > DAILY_BYTES) throw new HttpError(429, `Bugün en fazla ${mbOf(DAILY_BYTES)} MB dosya yükleyebilirsin; yarın tekrar dene`);
  daily.set(uid, { day, bytes: used + size });
}

/** A signed address for one new file of `uid`: this kind, type and size, for ten minutes. */
export function uploadAddress(kind, uid, contentType, size) {
  const key = newKey(kind, uid, contentType);
  // Write-once (If-None-Match: *, signed, so it must be sent): the address can't put other bytes over a file once
  // the server has checked it (the face check's portrait, a voice clip, an album photo are read back, then used
  // by their address). Every app sends `headers` as given; R2 evaluates it atomically. Not for staff's kinds:
  // they upload from the app's web version too, where the bucket's CORS rule allows only content-type
  // (docs/HEDIYE_YONETIMI.md), and a staff file isn't checked against the one who uploaded it.
  const once = KINDS[kind].admin ? {} : { 'if-none-match': '*' };
  // The address and the size are signed, the type isn't: Expo's fetch on the phone sends a file with the
  // file's own type, which is empty for a file read from the phone, and the storage refused that against a
  // signed type (403). The type is checked where the file is used (verifyUpload). It still goes back for the
  // phone to send, as the storage keeps it with the file.
  const headers = { 'content-type': contentType, ...once };
  const uploadUrl = presign({
    method: 'PUT',
    url: `${endpointOf()}/${env.S3_BUCKET}/${key}`,
    region: env.S3_REGION ?? 'auto',
    accessKey: env.S3_KEY,
    secretKey: env.S3_SECRET,
    expires: EXPIRES,
    headers: { 'content-length': String(size), ...once },
  });
  return { uploadUrl, method: 'PUT', headers, publicUrl: storedUrl(key), expiresIn: EXPIRES };
}

/** The type and size a file of this kind may have; throws the sentence to show. */
export function checkUpload(kind, contentType, size) {
  if (!KINDS[kind].types.includes(contentType)) throw new HttpError(400, 'Bu dosya türü yüklenemez');
  if (!Number.isSafeInteger(size) || size < 1 || size > kindMax(kind, contentType)) throw tooBig(kindMax(kind, contentType), Number.isSafeInteger(size) ? size : 0);
}

export const mediaRoutes = {
  async 'POST /api/media/upload-url'(req) {
    const u = await auth(req);
    if (!env.S3_ENDPOINT || !env.S3_BUCKET || !env.S3_KEY || !env.S3_SECRET || !env.S3_PUBLIC_URL) throw new HttpError(503, 'Fotoğraf yükleme henüz açık değil');
    // Staff upload in bulk (a set of 24 frames, each a still and a moving picture, from the panel's Mağaza).
    limit(`media:${u.id}`, u.role === 'admin' ? 120 : 20, 'Çok fazla yükleme, biraz bekle');
    const { kind, contentType, size } = await readJson(req);
    const k = typeof kind === 'string' && Object.hasOwn(KINDS, kind) ? KINDS[kind] : null;
    if (!k) throw new HttpError(400, 'Geçersiz yükleme türü');
    if (k.admin && u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    if (k.may && !(await k.may(u.id))) throw new HttpError(403, k.refused);
    checkUpload(kind, contentType, size);
    if (u.role !== 'admin') spendDaily(u.id, size);
    return uploadAddress(kind, u.id, contentType, size);
  },
};
