// What the "Ben" tab and my own profile show about me, as plain rules (tests/profile-affiliation.test.ts).
// With a server (live mode) every number and link here comes from the server: my follower counts and id
// (lib/live/me-stats), my agency (GET /api/agency/me), my profile (GET /api/me) and what else I filled in
// (lib/live/my-filled). The demo data in data/mock,
// data/agency and data/profile stays for the offline demo only.
import { ROLE_LABEL } from '@/data/agency';
import { MOMENTS, type User } from '@/data/mock';
import { profileCompletion, profileExtras, type ProfileExtras } from '@/data/profile';
import type { Me } from '@/lib/agency-net';
import type { ServerMe } from '@/lib/api';
import { serverNo } from '@/lib/public-no';
import { verifyCard } from '@/lib/verify-core';

/** /api/me as it may grow: a verified flag and the birth date are read when the server sends them. */
export type ServerMeView = ServerMe & { verified?: boolean; birthDate?: string | null };

/**
 * The server profile as the phone's own profile (`me`). Every field is the server's, empty when the person never
 * filled it in, so nothing of the demo profile (the 'sen' handle, a sample birth date, a blue tick) survives a
 * sign-in. verified stays false until the server itself says so.
 */
export function profileFromServer(u: ServerMeView): Partial<User> {
  return {
    name: u.name,
    bio: u.bio,
    interests: u.interests,
    gender: u.gender ?? undefined,
    age: u.age ?? 0,
    city: u.city ?? '',
    username: u.username ?? '',
    avatar: u.avatarUrl ?? '',
    birthDate: u.birthDate ? u.birthDate.slice(0, 10) : '',
    joinedAt: u.createdAt ? u.createdAt.slice(0, 10) : '',
    verified: u.verified === true,
    // My own number from the sign-in answer itself, so the ID shows at once (none: another account's never stays).
    publicNo: serverNo(u.publicNo) ?? undefined,
  };
}

/** My agency as the profile pill shows it. */
export type AgencyLink = { id: string; name: string; role: 'owner' | 'staff' | 'member' };
export const AGENCY_ROLE_TEXT: Record<AgencyLink['role'], string> = { owner: ROLE_LABEL.owner, staff: 'Ajans ekibi', member: ROLE_LABEL.member };

/** Someone else's place in the agency their profile shows (GET /api/user `agency.role`): its owner, else a streamer. */
export const theirAgencyRole = (role: unknown) => (role === 'owner' ? ROLE_LABEL.owner : 'Yayıncı');

/**
 * My agency from the server's answer (GET /api/agency/me, the same one /ajans shows): an approved (or suspended)
 * agency I own or work for, else the agency I stream for. A draft or an application still waiting is not one yet.
 */
export function agencyLinkOf(d: Me | null): AgencyLink | null {
  if (!d) return null;
  const live = (a: Me['agencies'][number]) => a.status === 'approved' || a.status === 'suspended';
  const run = d.agencies.find((a) => a.viewer === 'owner' && live(a)) ?? d.agencies.find((a) => a.viewer === 'staff' && live(a));
  if (run) return { id: run.id, name: run.name, role: run.viewer === 'owner' ? 'owner' : 'staff' };
  if (d.membership) return { id: d.membership.agency.id, name: d.membership.agency.name, role: 'member' };
  return null;
}

/** A row of the Ben menu. */
export type MenuFlags = {
  agencyOnly?: boolean;
  /** Admin screen: shown in demo builds only (lib/build). */
  demoOnly?: boolean;
  /** Example data only: hidden when the app talks to the server. */
  localOnly?: boolean;
  /** Asistan merkezi: only for an agency assistant now. */
  assistantOnly?: boolean;
};
/** Owners, 25 Nov 2026: a woman who joined an agency (a member, not its owner or staff) never sees the agency's screens. */
export const agencyScreensHidden = (gender: User['gender'], role: AgencyLink['role'] | null | undefined) => gender === 'Kadın' && role === 'member';
/**
 * Owners, 25 Nov 2026: Yayıncı Merkezi only for a woman who is a streamer (live: the server says so, null until read);
 * never for a man, nor a woman who is not one yet.
 */
export const streamerCenterVisible = (gender: User['gender'], streamer: boolean | null | undefined) => gender === 'Kadın' && streamer === true;
/** `hasAgency` null: the server's answer is not in yet, so no agency row shows. */
export function rowVisible(m: MenuFlags, ctx: { demo: boolean; live: boolean; hasAgency: boolean | null; agencyHidden?: boolean; assistant?: boolean }) {
  if (m.demoOnly && !ctx.demo) return false;
  if (m.localOnly && ctx.live) return false;
  if (m.assistantOnly && ctx.assistant !== true) return false;
  if (m.agencyOnly) return ctx.hasAgency === true && !ctx.agencyHidden;
  return true;
}

/** What stands in Ben's agency box: Ajans Merkezi, Yayıncı Merkezi, Ajans Sohbet Grubu, Ajansa Geç, Yayıncı Ol. */
export type BenTile = 'agency' | 'center' | 'chat' | 'move' | 'start';
/**
 * Ben's box under Oyun merkezi (owners, 23 Dec 2026), in its order; empty: no box. It took the place of the rows
 * Ajans merkezi, Yayıncı Merkezi, Ajans sohbet grubu and Yayıncı ol, for the same people, with one addition: a woman
 * who streams for an agency has its chat now (its other screens stay hidden from her).
 * - `hasAgency` and `streamer` null: not read from the server yet, so what depends on them waits (no "Yayıncı Ol"
 *   flash for an owner).
 * - Yayıncı Ol (owners, 26 Nov 2026): only a woman with no agency, and not on a phone whose streamer is another account
 *   (`deviceTaken`). One who streams already (held by the centre) finds the same page as Ajansa Geç.
 */
export function benTiles(c: { gender: User['gender']; hasAgency: boolean | null; role: AgencyLink['role'] | null | undefined; streamer: boolean | null | undefined; deviceTaken: boolean }): BenTile[] {
  const center = streamerCenterVisible(c.gender, c.streamer);
  const inside = c.hasAgency === true;
  const hidden = agencyScreensHidden(c.gender, c.role);
  const out: BenTile[] = [];
  if (inside && !hidden) out.push('agency');
  if (center) out.push('center');
  if (inside && (!hidden || center)) out.push('chat');
  if (c.gender === 'Kadın' && c.hasAgency === false && !c.deviceTaken) out.push(center ? 'move' : 'start');
  return out;
}

/** Whether my own request to join an agency waits for its answer (an agency's invitation to me is not one). */
export const joinWaiting = (d: Me) => (d.requests ?? []).some((r) => r.kind === 'join');

/** A label broken at the space nearest its middle: three tiles side by side keep the same two lines in every language. */
export function twoLines(label: string): string {
  const spaces = [...label].flatMap((c, i) => (c === ' ' ? [i] : []));
  if (!spaces.length) return label;
  const at = spaces.reduce((a, b) => (Math.abs(b - label.length / 2) < Math.abs(a - label.length / 2) ? b : a));
  return `${label.slice(0, at)}\n${label.slice(at + 1)}`;
}

/**
 * What I filled in beyond my basics, as the server last said (lib/live/my-filled); a part not read yet is missing.
 * `album`: how many photos my album has. `photoPost`: whether a post of mine on Anlar has a photo. `voice`: whether I
 * have a Ses tanıtımı. `genderVerified`: my gender check passed (an older server doesn't say).
 */
export type MyFilled = { extras?: ProfileExtras; album?: number; photoPost?: boolean; voice?: boolean; genderVerified?: boolean };
/** My posts decide whether I have a photo only while my album is empty: whether they are still to be read for that. */
export const photoUnsettled = (f: MyFilled | null) => f?.album === 0 && f.photoPost === undefined;

/**
 * My profile's completion (%), the one count behind Ben's pill and my profile's card. Live: null until all it counts
 * is read, so a number too low never shows and then jumps. Demo: the sample extras and posts, and the `voice` kept on
 * this phone. Verified as my profile's own card says it (verifyCard): the gender check gives no blue badge, so with the
 * badge alone nobody could reach 100.
 */
export function myCompletion(me: User, live: boolean, filled: MyFilled | null): number | null {
  const voice = filled?.voice === true;
  if (!live) return profileCompletion(me, profileExtras(me), { verified: me.verified, photo: MOMENTS.some((m) => m.userId === me.id && m.image), voice });
  if (!filled?.extras || filled.album === undefined || photoUnsettled(filled)) return null;
  const verified = verifyCard({ verified: me.verified, genderVerified: filled.genderVerified, gender: me.gender, isMe: true }).done;
  return profileCompletion(me, filled.extras, { verified, photo: filled.album > 0 || filled.photoPost === true, voice });
}
