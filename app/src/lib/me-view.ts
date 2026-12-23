// What the "Ben" tab and my own profile show about me, as plain rules (tests/profile-affiliation.test.ts).
// With a server (live mode) every number and link here comes from the server: my follower counts and id
// (lib/live/me-stats), my agency (GET /api/agency/me) and my profile (GET /api/me). The demo data in data/mock,
// data/agency and data/profile stays for the offline demo only.
import { ROLE_LABEL } from '@/data/agency';
import { MOMENTS, type User } from '@/data/mock';
import { profileCompletion, profileExtras, type ProfileExtras } from '@/data/profile';
import type { Me } from '@/lib/agency-net';
import type { ServerMe } from '@/lib/api';
import { serverNo } from '@/lib/public-no';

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

// The server keeps none of the extra profile fields (height, job, tags…): in live mode none of them count.
const NO_EXTRAS: ProfileExtras = { height: 0, weight: 0, job: '', languages: [], zodiac: '', slogan: null, tags: [], relationship: '', education: '', birthday: '' };

/** Profile completion (%) from what is filled in; the same count as my profile screen (data/profile). */
export function myCompletion(me: User, live: boolean) {
  // The server keeps no photo posts on a profile yet, so none count in live mode either.
  const photos = live ? 0 : MOMENTS.filter((m) => m.userId === me.id && m.image).length;
  return profileCompletion(me, live ? NO_EXTRAS : profileExtras(me), photos);
}
