// Oda Süslemesi and Oda Kapağı of a server room (server/api/room-decor.mjs): the settings read what the room has,
// and each change goes to the server, which charges, stores and tells every phone in the room. The answer's room
// reaches the lists and the open room at once (putRoomAnswer). A charge carries a request id the server keeps
// once (lib/live once), so a request repeated after a lost answer never pays twice.
import * as api from '@/lib/api';
import { applyServerUser, once, putRoomAnswer, refreshWallet } from '@/lib/live';
import { putPhoto, type PickedImage } from '@/lib/live/profile';
import { parseRoomDecor } from '@/lib/room-decor';
import { putMovingSource, type PickedSource } from '@/lib/live/rank-media';

const took = (r: { room: api.ServerRoom; decor: api.RoomDecor }) => {
  putRoomAnswer(r.room);
  return parseRoomDecor(r.decor);
};

export const loadRoomDecor = async (room: string) => parseRoomDecor(await api.roomDecor(room));
/** A free background (`bgId` null: the theme's stage). */
export const pickFreeBackground = async (room: string, bgId: string | null) => took(await api.pickRoomBackground(room, { pick: 'free', bgId }));
/** One of what the owner has: 'custom' (their picture) or a paid background. */
export const pickOwnedBackground = async (room: string, pick: string) => took(await api.pickRoomBackground(room, { pick }));

/** Buys a paid background at the price and days the shelf showed (`days` null: for good); the room shows it at once. */
export async function buyBackground(room: string, sku: string, price: number, days: number | null) {
  const r = await once(`roombg:${room}:${sku}`, (ref) => api.buyRoomBackground(room, sku, price, days, ref));
  applyServerUser(r, 'Oda süslemesi');
  return took(r);
}

/**
 * My own picture (already cut to the stage's shape) as the room's background: uploaded, then set. Outside a paid
 * term the server charges `price` (what the screen showed); inside one it only replaces the picture. Resolves with
 * the decoration and whether coins were taken.
 */
export async function setCustomBackground(room: string, img: PickedImage, price: number) {
  // One request id for the whole try: the upload is repeated on a retry, the charge is not.
  const r = await once(`roombg:${room}:custom`, async (ref) => api.setRoomCustomBackground(room, await putPhoto('roombg', img), price, ref));
  if (r.user) applyServerUser({ user: r.user }, 'Oda süslemesi');
  // No balance in the answer (the picture was only replaced, or an earlier try had already paid): read it.
  else void refreshWallet().catch(() => {});
  return { decor: took(r), charged: r.charged };
}

/** Özel oda arka planı (Rütbe): my picture as the background for free while my Rütbe gives it (no coins move). */
export async function setRankBackground(room: string, img: PickedImage) {
  return took(await api.setRoomRankBackground(room, await putPhoto('roombg', img)));
}

export const removeCustomBackground = async (room: string) => took(await api.removeRoomCustomBackground(room));

/** Oda Kapağı: the picture (already cut to the lists' square) uploaded and put on the room's card; null takes it
 *  off. Resolves with the uploaded cover's address as the server keeps it (null: none). */
export async function setCover(room: string, img: PickedImage | null) {
  const r = await api.setRoomCover(room, img ? await putPhoto('roomcover', img) : null);
  putRoomAnswer(r);
  return r.coverUrl ?? null;
}

/**
 * Dinamik oda kapağı (Rütbe): the picked video or GIF uploaded as it is and made the room's animated cover by the
 * server (its first frame becomes the still cover). Throws the server's sentence (the right, the file).
 */
export async function setAnimatedCover(room: string, src: PickedSource) {
  return took(await api.setRoomAnimatedCover(room, await putMovingSource(src)));
}
/** Takes the animated cover off; its still frame stays the cover. */
export const removeAnimatedCover = async (room: string) => took(await api.removeRoomAnimatedCover(room));
