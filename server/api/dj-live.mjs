// DJ modu (owners, 24 Nov 2026): a room's DJ or its owner plugs a mixer or DJ controller into the phone (a USB/OTG
// sound card or a cable) and sends the mix live to the room from their mic. The phone then sends the mic without any
// voice processing (no noise suppression, echo cancellation, gain control or AI cleaning) at music quality
// (`dj_live_kbps`, Canlı ayarlar › Odalar) instead of a voice's ~32 kbps, from the input the DJ picked (app
// components/room/dj-live, lib/livekit-engine setDjMode). The room's file music (music.mjs) is a separate thing and
// keeps working as it did.
//
//   GET  /api/rooms/dj-live?room=      → { may, on, kbps, perRoom, live: [{ id, publicNo, name, phone? }], phone: { may, on, open } }
//   POST /api/rooms/dj-live { room, on, source? } → { on, kbps }
//
// Telefon sesi (owners, 26 Dec 2026: "telefonda çalıyorsam odaya gitsin"; source 'phone', docs/TELEFON_SESI.md): what
// other apps play on the phone (YouTube, Spotify…) goes to the room in the person's mic track, mixed in on the phone
// after its voice processing (app modules/similar-phone-sound), so the mic itself stays as it is. Everyone who plays
// music in the room may (owner, admins, DJs: music.mjs), unless it is off (`phone_sound_on`). It is a music stream like
// DJ modu: the same quality, the same places in a room (`dj_live_per_room`) and the same attribute, "phone" instead of
// "1" (older apps read only "1", so they show no "canlı DJ" for it). One music at a time: it doesn't start over the
// room's playing song or YouTube screen, and music.mjs asks phoneSoundOf before it starts a song.
//
// Who: the room's owner and its DJs (room_djs) — the owners' choice; not admins (they are not DJs, music.mjs), not
// anyone else on a mic. Turning it on also needs: the room open, DJ modu not switched off (kbps 0), me in the voice
// room on a mic, and fewer than `dj_live_per_room` others in DJ modu there (each is a full music stream to every
// listener). The server then writes my `dj` participant attribute "1" in LiveKit, which every phone in the room shows
// ("canlı DJ"); off writes "". A phone could write its own attribute (canUpdateOwnMetadata, for its seat), so counts
// and the app's bar only take people who may. Taken off the DJs (music.mjs POST /api/rooms/dj) the attribute is
// cleared at once and that phone turns DJ modu off (it follows its own attribute); off the mic, the phone turns it off.
// Only the attribute is the server's: the sound itself never passes through us.
import { HttpError, UUID, auth, db, limit, readJson } from './core.mjs';
import { live } from './live-settings.mjs';
import { roomService, voiceParticipants } from './live.mjs';
import { liveKitName } from './rooms.mjs';
// music.mjs imports this file too; roomMusic is only used inside a handler, after both have loaded.
import { roomMusic } from './music.mjs';

/** DJ modu's numbers now: kbps 0 = off. phone: Telefon sesi may be turned on (it needs a quality too). */
export const djRules = (s = live()) => {
  const kbps = s.djLiveKbps ?? 96;
  return { kbps, perRoom: s.djLivePerRoom ?? 1, phone: kbps > 0 && (s.phoneSoundOn ?? 1) === 1 };
};

async function roomOf(id) {
  if (typeof id !== 'string' || !UUID.test(id)) throw new HttpError(400, 'Geçersiz oda');
  const r = await db.query('SELECT id, owner, closed_at FROM rooms WHERE id = $1', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Oda bulunamadı');
  return r.rows[0];
}

/** The people who may be in DJ modu in this room: its owner and its DJs. */
async function djsOf(room) {
  const r = await db.query('SELECT user_id FROM room_djs WHERE room_id = $1', [room.id]);
  return new Set([room.owner, ...r.rows.map((x) => x.user_id)]);
}

/** The people whose phone's sound may go to the room: who plays its music (music.mjs mayPlay). */
async function phoneStaffOf(room, djs) {
  const r = await db.query('SELECT user_id FROM room_admins WHERE room_id = $1', [room.id]);
  return new Set([...djs, ...r.rows.map((x) => x.user_id)]);
}

/** My `dj` attribute in the LiveKit room ('1' DJ modu, 'phone' Telefon sesi, '' neither); false when LiveKit doesn't have me there. */
const writeDj = (room, uid, value) => roomService('UpdateParticipant', { room, identity: uid, attributes: { dj: value } }, { roomAdmin: true, room });

/** Someone left the room's DJs or admins, or a higher rank started a song (music.mjs): out of DJ modu or Telefon sesi at once. Never throws. */
export function endDjLive(roomId, uid) {
  const name = liveKitName(roomId);
  writeDj(name, uid, '').catch((e) => console.error('livekit UpdateParticipant dj', name, String(e).slice(0, 200)));
}

/** This person sends music now: in DJ modu, or their phone's sound, and may (a phone can write its own attribute). */
const sends = (p, djs, staff) => (p.dj && djs.has(p.identity)) || (p.phone && staff.has(p.identity));

/**
 * Who sends music live in the room now (only people who may), with their ID in the app; `phone` on those whose phone's
 * sound it is. [] when LiveKit can't say.
 */
async function liveDjs(room, djs, staff) {
  const people = await voiceParticipants(liveKitName(room.id)).catch(() => null);
  const on = new Map((people ?? []).filter((p) => sends(p, djs, staff)).map((p) => [p.identity, p]));
  if (!on.size) return [];
  const r = await db.query('SELECT id, name, public_no FROM users WHERE id = ANY($1::uuid[])', [[...on.keys()]]);
  return r.rows.map((x) => ({ id: x.id, publicNo: x.public_no === null ? null : String(x.public_no), name: x.name ?? 'Üye', ...(on.get(x.id).phone && { phone: true }) }));
}

/**
 * Whose phone's sound goes to the room now ({ id, name }), for music.mjs: a song doesn't start over it. Only people who
 * may; null when nobody's, or LiveKit can't say (the music then goes on as it always did).
 */
export async function phoneSoundOf(room) {
  const people = await voiceParticipants(liveKitName(room.id)).catch(() => null);
  if (!people?.some((p) => p.phone)) return null;
  const staff = await phoneStaffOf(room, await djsOf(room));
  const who = people.find((p) => p.phone && staff.has(p.identity));
  if (!who) return null;
  const r = await db.query('SELECT name FROM users WHERE id = $1', [who.identity]);
  return { id: who.identity, name: r.rows[0]?.name ?? 'Üye' };
}

/** Telefon sesi doesn't start over what already plays in the room: its YouTube screen or a song of its list. */
async function freeForPhone(room) {
  if ((await db.query('SELECT video IS NOT NULL AS on FROM rooms WHERE id = $1', [room.id])).rows[0].on) throw new HttpError(409, 'Önce YouTube ekranını kapat');
  const m = await roomMusic(room.id);
  if (m.tracks.length && m.startedAt !== null && m.pausedAt === null) throw new HttpError(409, 'Odada şu an müzik çalıyor. O durunca telefonunun sesini verebilirsin.');
}

export const djLiveRoutes = {
  async 'GET /api/rooms/dj-live'(req, url) {
    const me = await auth(req);
    const room = await roomOf(url.searchParams.get('room'));
    const { kbps, perRoom, phone } = djRules();
    const djs = await djsOf(room);
    const staff = await phoneStaffOf(room, djs);
    const list = room.closed_at ? [] : await liveDjs(room, djs, staff);
    const mine = list.find((x) => x.id === me.id);
    return {
      may: !room.closed_at && kbps > 0 && djs.has(me.id),
      on: !!mine && !mine.phone,
      kbps,
      perRoom,
      live: list,
      phone: { may: !room.closed_at && phone && staff.has(me.id), on: !!mine?.phone, open: phone },
    };
  },

  async 'POST /api/rooms/dj-live'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const room = await roomOf(b.room);
    const byPhone = b.source === 'phone';
    if (typeof b.on !== 'boolean') throw new HttpError(400, 'DJ modu açık ya da kapalı olmalı');
    if (b.source !== undefined && b.source !== 'mixer' && !byPhone) throw new HttpError(400, 'Geçersiz ses kaynağı');
    const name = liveKitName(room.id);
    const { kbps, perRoom, phone } = djRules();
    if (!b.on) {
      // Off is always allowed (and never fails the phone: it has already turned its sound back to a voice's).
      await writeDj(name, me.id, '').catch((e) => console.error('livekit UpdateParticipant dj', name, String(e).slice(0, 200)));
      return { on: false, kbps };
    }
    if (room.closed_at) throw new HttpError(410, 'Oda kapandı');
    if (byPhone ? !phone : kbps <= 0) throw new HttpError(403, byPhone ? 'Telefon sesi şu an kapalı' : 'DJ modu şu an kapalı');
    const djs = await djsOf(room);
    const staff = await phoneStaffOf(room, djs);
    if (byPhone && !staff.has(me.id)) throw new HttpError(403, 'Telefon sesini oda sahibi, yöneticiler ve DJ’ler verir');
    if (!byPhone && !djs.has(me.id)) throw new HttpError(403, 'DJ modunu oda sahibi ve odanın DJ’leri açar');
    limit(`djlive:${me.id}`, 20, 'Çok sık açıp kapattın, biraz bekle');
    const people = await voiceParticipants(name).catch(() => null);
    if (people === null) throw new HttpError(503, 'Ses sunucusu şu an bağlı değil');
    const mine = people.find((p) => p.identity === me.id);
    if (!mine) throw new HttpError(409, 'Önce odaya gir');
    if (mine.seat === null) throw new HttpError(409, byPhone ? 'Telefon sesi için önce mikrofona çık' : 'DJ modu için önce mikrofona çık');
    const others = people.filter((p) => p.identity !== me.id && sends(p, djs, staff));
    if (others.length >= perRoom) {
      const one = others[0].phone ? 'Odada şu an başka birinin telefon sesi çalıyor' : 'Odada şu an başka bir DJ canlı yayında';
      throw new HttpError(409, perRoom === 1 ? one : `Odada aynı anda en çok ${perRoom} DJ canlı yayın yapabilir`);
    }
    if (byPhone) await freeForPhone(room);
    if (!(await writeDj(name, me.id, byPhone ? 'phone' : '1'))) throw new HttpError(409, 'Önce odaya gir');
    return { on: true, kbps };
  },
};
