// Live mode (lib/live): the profile screen (kullanici/[id]) on the server.
// - Followers, following and the follow state come from GET /api/user, for my own profile too.
// - My edits go to PATCH /api/me; the screen shows them (and says "kaydedildi") only after the server took them.
// - A new profile photo goes straight to the storage (POST /api/media/upload-url, then PUT), then its address to
//   PATCH /api/me, so other phones see it. An album photo the same way, then POST /api/me/photos.
// - Someone's levels, friends, received gifts, staff role, extras and album come with GET /api/user; their Vitrin
//   with GET /api/user/showcase; my extras go to PATCH /api/me/extras (server/api/profiles.mjs, lib/profile-more).
// Ids here are server ids (lib/live toServer). Only lib/api is used, so the unit tests can run this under Node
// (tests/live-profile.test.ts). Without a server address the screen never calls it.
import { useSyncExternalStore } from 'react';

import * as api from '@/lib/api';
import { openLocal, sendFile, type LocalFile, type Sent } from '@/lib/file-upload';
import { putServerUser, type User } from '@/data/mock';
import type { HereRoom } from '@/lib/follow-room';
import { serverNo } from '@/lib/public-no';
import { putLevels } from '@/lib/live/levels';
import { myFilledOwner, putMyFilled } from '@/lib/live/my-filled';
import { putDistance } from '@/lib/live/distances';
import { extrasFromServer, extrasPatch, showcaseView, type ExtrasDraft, type ShowcaseView } from '@/lib/profile-more';
import { cardLookOf, medalIds, type CardLook } from '@/lib/person-card';
import { putMarks } from '@/lib/mark-store';
import { parseMarks } from '@/lib/profile-marks';
import { parseVoice, type VoiceIntro } from '@/lib/voice-intro-core';
import { dayOf } from '@/lib/verify-core';
import { parsePresence, presenceFields } from '@/lib/presence';

/** A profile's online / last seen fields, when the server sent them (an older one sends none: what was known stays). */
const presenceOf = (p: unknown) => {
  const pres = parsePresence(p);
  return pres ? presenceFields(pres) : {};
};

// Someone's agency and family as their profile last answered, by server id (the profile pills and sections).
const ties = new Map<string, api.ProfileTies>();
const tieListeners = new Set<() => void>();
export function putTies(serverId: string, t: api.ProfileTies) {
  ties.set(serverId, { agency: t.agency, family: t.family });
  tieListeners.forEach((l) => l());
}
const subscribeTies = (l: () => void) => {
  tieListeners.add(l);
  return () => void tieListeners.delete(l);
};
/** Their agency and family; undefined until their profile was read. */
export const tiesOf = (serverId: string | null) => (serverId ? ties.get(serverId) : undefined);
export const useTies = (serverId: string | null) => useSyncExternalStore(subscribeTies, () => tiesOf(serverId), () => tiesOf(serverId));

/**
 * `blockedByMe`: whether the server already has my block, so a read sent right after a block can be told apart.
 * `followers` / `following` are totals, `oneWay` the profile's Takipçi and Takip (lib/follow-ties tieCounts). The rest
 * (one-way counts, levels, friends, received gifts, staff role, extras, album) is missing from an older server.
 */
export type SocialCounts = { followers: number; following: number; oneWay?: { followers: number; following: number }; isFollowing: boolean; blockedByMe: boolean } & Partial<api.ProfileMore> & {
  /** The room they are in now, as the server lets me see it ("Şu an odada"); null: none or not shown. */
  room?: HereRoom | null;
  /** Read for the room's person card (`card`): their medal ids (an older server sends none) and their look. */
  medals?: string[];
  look?: CardLook | null;
  /** Ses tanıtımı: their clip, null for none; absent when the server sent none (an older one). */
  voice?: VoiceIntro | null;
  /** Cinsiyet doğrulaması: their gender check passed (my own too); absent when the server sent none (an older one). */
  genderVerified?: boolean;
};

/** My profile as the server keeps it. Empty fields stay empty, so no demo value (a handle, a city) survives. */
export function meFromServer(u: api.ServerMe): Partial<User> {
  return {
    name: u.name,
    bio: u.bio ?? '',
    interests: u.interests ?? [],
    city: u.city ?? '',
    username: u.username ?? '',
    gender: u.gender ?? undefined,
    // "Gizli": I still see my gender, marked as hidden from others.
    showGender: u.genderHidden !== true,
    // Kadın yüz doğrulaması (server woman-rule.mjs): an older server sends neither.
    womanVerified: u.womanVerified === true,
    womanVerifyFrom: dayOf(u.womanVerifyFrom),
    ...(typeof u.age === 'number' && { age: u.age }),
    // No birth date on the server (age null): a date this phone remembers is not mine (owners, 22 Nov 2026).
    ...(u.age === null && { birthDate: '' }),
    ...(u.avatarUrl && { avatar: u.avatarUrl }),
    // Kapak resmi: the server's (none: the profile photo there); an older server sends no field, and nothing changes.
    ...(u.coverUrl !== undefined && { cover: coverOf(u.coverUrl) }),
    ...(u.createdAt && { joinedAt: u.createdAt.slice(0, 10) }),
    // My own number, the ID my profile shows (none until the server sends it: data/profile publicIdOf).
    ...(serverNo(u.publicNo) && { publicNo: serverNo(u.publicNo)! }),
  };
}

/** A photo only this phone can open (a picked file), not one other phones can load. */
export const isLocalPhoto = (uri?: string | null) => !!uri && /^(file|content|ph|assets-library|blob):/i.test(uri);

/**
 * GET /api/me: my profile for the screen and the edit form. `localAvatar`: the photo this phone shows for me. An
 * account opened before güncelleme 6 kept its sign-up photo on the phone only (the server had none, so others saw a
 * blank face): it goes up now, once. If that fails (the file is gone, no connection) nothing changes and it is tried
 * again next time.
 */
export async function loadMe(localAvatar?: string): Promise<Partial<User>> {
  const r = await api.apiRequest<{ user: api.ServerMe }>('GET', '/api/me');
  if (!r.user.avatarUrl && isLocalPhoto(localAvatar)) {
    try {
      return await uploadAvatar({ uri: localAvatar! });
    } catch {
      // Keep what the phone shows; the next profile visit tries again.
    }
  }
  return meFromServer(r.user);
}

/** My own profile as GET /api/user has it: what my completion (%) counts of it (what an older server leaves out: none). */
export const noteMyProfile = (serverId: string, p: Partial<Pick<api.PublicUser, 'extras' | 'photos' | 'voice' | 'genderVerified'>>) =>
  putMyFilled(serverId, { extras: extrasFromServer(p.extras), album: p.photos?.length ?? 0, voice: !!parseVoice(p.voice), genderVerified: p.genderVerified === true });

/**
 * Someone's public profile with their counts. Another person's age, city and interests also update what this
 * phone knows about them (data/mock); `mine`: my own profile, of which only the counts are used. `visit`: opened
 * on the profile screen, so it counts as a visit (their Profil ziyaretçileri). `card`: the room's person card, which
 * also gets their medals and look (and not the received-gift count, which it doesn't show).
 */
export async function loadPublicProfile(serverId: string, mine = false, visit = false, card = false): Promise<SocialCounts> {
  const started = Date.now();
  const p = await api.userProfile(serverId, visit && !mine, card);
  // Profil izleri: the marks on their photo now (lib/mark-store); an older server sends none.
  if (p.marks !== undefined) putMarks(serverId, parseMarks(p.marks), started);
  putTies(serverId, p);
  putLevels(serverId, p.levels);
  // "Ankara · 350 km" after their city (lib/live/distances).
  putDistance(serverId, p.distance, p.near);
  if (mine) noteMyProfile(serverId, p);
  else {
    putServerUser({
      id: p.id,
      name: p.name,
      // No age on the server stays unknown (0), never a made-up number.
      ...(p.age ? { age: p.age } : {}),
      city: p.city ?? '',
      bio: p.bio,
      interests: p.interests,
      // A gender they hide comes as none: one known from before goes too (an older server sends none of the extras).
      ...(p.extras ? { gender: p.gender ?? undefined, country: p.extras.country ?? undefined } : p.gender ? { gender: p.gender } : {}),
      ...(p.username && { username: p.username }),
      ...(p.avatarUrl && { avatar: p.avatarUrl }),
      // Kapak resmi as the server has it now (one taken away goes); an older server sends none.
      ...(p.coverUrl !== undefined && { cover: coverOf(p.coverUrl) }),
      ...(serverNo(p.publicNo) && { publicNo: serverNo(p.publicNo)! }),
      // The blue badge as the server says it now (verify.mjs): one that dropped (a new photo) goes too.
      verified: p.verified === true,
      // Cinsiyet doğrulaması as the server says it now; an older server sends none (the card then goes by the badge).
      ...(typeof p.genderVerified === 'boolean' && { genderVerified: p.genderVerified }),
      // "Çevrimiçi" / "Son görülme ..." as the server shows it (lib/presence); an older server sends neither.
      ...presenceOf(p),
    });
  }
  return {
    followers: p.followers,
    following: p.following,
    ...(p.oneWay && { oneWay: p.oneWay }),
    isFollowing: p.isFollowing,
    blockedByMe: !!p.blockedByMe,
    ...(p.levels && { levels: p.levels }),
    ...(typeof p.friends === 'number' && { friends: p.friends }),
    ...(typeof p.giftsReceived === 'number' && { giftsReceived: p.giftsReceived }),
    ...(p.staff !== undefined && { staff: p.staff }),
    ...(p.extras && { extras: p.extras }),
    ...(p.photos && { photos: p.photos }),
    ...(p.levelsHidden && { levelsHidden: p.levelsHidden }),
    // "Şu an odada" (lib/follow-room): never on my own profile, where my own open room shows instead.
    ...(!mine && p.room && { room: p.room }),
    ...(card && cardPart(p.medals, p.looks)),
    ...voicePart(p.voice),
    ...(typeof p.genderVerified === 'boolean' && { genderVerified: p.genderVerified }),
  };
}

/** Ses tanıtımı: the clip when the server's answer has a readable one (or says none). */
function voicePart(v: unknown): Pick<SocialCounts, 'voice'> {
  const voice = parseVoice(v);
  return voice === undefined ? {} : { voice };
}

/** What the card adds: the medals when the server sent them (an older one doesn't), and the look when it is readable. */
function cardPart(medals: unknown, looks: unknown): Pick<SocialCounts, 'medals' | 'look'> {
  const ids = medalIds(medals);
  return { ...(ids && { medals: ids }), look: cardLookOf(looks) };
}

/** Their Vitrin (gift wall, entry effects, medals, titles) as the server has it, in the app's names. */
export const loadShowcase = async (serverId: string): Promise<ShowcaseView> => showcaseView(await api.showcase(serverId));

/** Saves my extras, the country and whether my gender is hidden; the answer is what the server now keeps. */
export async function saveMyExtras(d: ExtrasDraft, country: string | null, genderHidden: boolean) {
  const owner = myFilledOwner();
  const x = await api.saveExtras(extrasPatch(d, country, genderHidden));
  putMyFilled(owner, { extras: extrasFromServer(x) });
  return x;
}

/** A new album photo: made smaller and put in the storage (uploadPhoto), then added to my album; resolves with it. */
export async function addAlbumPhoto(img: PickedImage): Promise<api.AlbumPhoto[]> {
  const owner = myFilledOwner();
  return keepAlbum(owner, await api.addAlbumPhoto(await uploadPhoto('album', img)));
}
export async function removeAlbumPhoto(id: number): Promise<api.AlbumPhoto[]> {
  const owner = myFilledOwner();
  return keepAlbum(owner, await api.removeAlbumPhoto(id));
}
/** My album after a change, for my completion (%) too. */
function keepAlbum(owner: string | null, photos: api.AlbumPhoto[]) {
  putMyFilled(owner, { album: photos.length });
  return photos;
}

/** Follow or unfollow on the server; the answer is the server's follow state. */
export const followOnServer = (serverId: string, on: boolean) => api.follow(serverId, on);

/** What the edit form sends. The birth date only when it was never set (the server takes it once). */
export type ProfileEdit = { name: string; username: string; bio: string; city: string; interests: string[]; gender?: 'Kadın' | 'Erkek'; birthDate?: string };

/** The PATCH /api/me body: trimmed, without an empty username (none chosen yet) or a birth date not entered. */
export function profilePatch(e: ProfileEdit): api.ProfilePatch & { username?: string } {
  const username = e.username.trim().toLowerCase();
  return {
    name: e.name.trim(),
    ...(username && { username }),
    bio: e.bio.trim(),
    city: e.city.trim(),
    interests: [...new Set(e.interests)],
    ...(e.gender && { gender: e.gender }),
    ...(e.birthDate && { birthDate: e.birthDate }),
  };
}

/** Saves my edit; the answer is my profile as the server now has it. A refusal (a taken username…) throws. */
export async function saveMyProfile(e: ProfileEdit): Promise<Partial<User>> {
  return meFromServer(await api.updateProfile(profilePatch(e)));
}

const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic' };
/** The photo's type: the picker's, else the file's, else from the file name (JPEG when nothing says). */
export function imageType(uri: string, picked?: string | null, file?: string) {
  if (picked) return picked;
  if (file) return file;
  const ext = uri.split('?')[0].split('.').pop()?.toLowerCase() ?? '';
  return TYPES[ext] ?? 'image/jpeg';
}

/** A photo the picker returned (expo-image-picker asset). */
export type PickedImage = { uri: string; mimeType?: string | null; width?: number; height?: number };

type PhotoKind = 'avatar' | 'cover' | 'moment' | 'dm' | 'album' | 'private' | 'notice' | 'ticket' | 'report' | 'familychat';
/**
 * How big a photo is kept, by use: its longest side in pixels and the JPEG quality. A phone photo (about 4000 px,
 * 3–8 MB) becomes 150–300 KB at 1280 px and looks the same on a phone screen, so the storage holds 10–20 times
 * more photos. Saving it again also drops the file's hidden details (where and on which phone it was taken).
 */
export const PHOTO_KEEP: Record<PhotoKind, { side: number; quality: number }> = {
  avatar: { side: 640, quality: 0.8 },
  // The profile's wide cover: as wide as a phone screen at its sharpest.
  cover: { side: 1280, quality: 0.8 },
  moment: { side: 1280, quality: 0.75 },
  dm: { side: 1280, quality: 0.75 },
  album: { side: 1280, quality: 0.75 },
  // Özel albüm: what people pay to see, kept a little sharper.
  private: { side: 1600, quality: 0.82 },
  notice: { side: 1600, quality: 0.8 },
  // A support ticket's evidence (a screenshot): its small print must stay readable.
  ticket: { side: 1600, quality: 0.8 },
  // A report's screenshot (Şikâyet kanıtları): the chat in it must stay readable, as a ticket's.
  report: { side: 1600, quality: 0.8 },
  // A photo in the family chat (Aile Faz 2): as a direct message's.
  familychat: { side: 1280, quality: 0.75 },
};

/** The resize that brings a `width`×`height` photo down to `side` on its longest side, or null when it fits. */
export function shrinkSize(width: number, height: number, side: number): { width: number } | { height: number } | null {
  if (!(width > 0 && height > 0) || Math.max(width, height) <= side) return null;
  return width >= height ? { width: side } : { height: side };
}

/** The picked photo made smaller (a JPEG within PHOTO_KEEP[kind]); the photo as picked when this phone can't
 *  (the upload then still goes, within the server's size cap). */
async function shrinkPhoto(kind: PhotoKind, img: PickedImage): Promise<PickedImage> {
  const keep = PHOTO_KEEP[kind];
  try {
    const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
    // The picker's size saves reading a big photo twice; without it the photo is read once to learn its size.
    const known = shrinkSize(img.width ?? 0, img.height ?? 0, keep.side);
    let ref = await (known ? ImageManipulator.manipulate(img.uri).resize(known) : ImageManipulator.manipulate(img.uri)).renderAsync();
    const size = known ? null : shrinkSize(ref.width, ref.height, keep.side);
    if (size) ref = await ImageManipulator.manipulate(img.uri).resize(size).renderAsync();
    const out = await ref.saveAsync({ compress: keep.quality, format: SaveFormat.JPEG });
    return { uri: out.uri, mimeType: 'image/jpeg', width: out.width, height: out.height };
  } catch {
    return img;
  }
}

/**
 * A new profile photo: a signed upload address for its exact type and size, the file PUT there, then its public
 * address saved as my avatar. Resolves with my profile as the server now has it; any step failing throws (and
 * nothing is saved), e.g. 503 while photo storage isn't set up on the server.
 */
export async function uploadAvatar(img: PickedImage): Promise<Partial<User>> {
  return meFromServer(await api.updateProfile({ avatarUrl: await uploadPhoto('avatar', img) }));
}

/** A cover address from the server: an https one, else none (the profile then shows the profile photo). */
export const coverOf = (url: unknown): string | undefined => (typeof url === 'string' && /^https?:\/\//.test(url) ? url : undefined);

/** A new cover picture (Kapak resmi), uploaded like the avatar and saved as my cover. Resolves with my profile. */
export async function uploadCover(img: PickedImage): Promise<Partial<User>> {
  return meFromServer(await api.updateProfile({ coverUrl: await uploadPhoto('cover', img) }));
}

/** Takes my cover away: the profile shows my profile photo there again. */
export async function removeCover(): Promise<Partial<User>> {
  return { cover: undefined, ...meFromServer(await api.updateProfile({ coverUrl: null })) };
}

/** The picked photo, made smaller first (shrinkPhoto), put in the app's storage for `kind` (an upload address for
 *  its type and size, then its bytes PUT there); resolves with its public address. Throws when a step fails, e.g. 503 while
 *  storage isn't set up. */
export async function uploadPhoto(kind: PhotoKind, picked: PickedImage): Promise<string> {
  return putPhoto(kind, await shrinkPhoto(kind, picked));
}

/** A photo already the size it is kept at (uploadPhoto's own, or a room picture cut to its shape: lib/room-picture)
 *  put in the app's storage for `kind`; resolves with its public address. */
export async function putPhoto(kind: PhotoKind | 'roombg' | 'roomcover' | 'eventcover' | 'familycover', img: PickedImage): Promise<string> {
  let file: LocalFile;
  try {
    file = await openLocal(img.uri);
  } catch {
    throw new Error('Fotoğraf okunamadı. Başka bir fotoğraf seç.');
  }
  try {
    const target = await api.uploadUrl(kind, imageType(img.uri, img.mimeType, file.type), file.size);
    let res: Sent;
    try {
      res = await sendFile(file, target);
    } catch {
      throw new Error('Fotoğraf yüklenemedi. İnternetini kontrol edip tekrar dene.');
    }
    if (!res.ok) throw new Error(`Fotoğraf yüklenemedi (${res.refusal}). Tekrar dene.`);
    return target.publicUrl;
  } finally {
    await file.release();
  }
}
