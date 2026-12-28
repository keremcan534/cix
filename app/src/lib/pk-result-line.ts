// Who won a PK and with what, for the two places that say it: the result screen (components/room/pk-result) and the
// line in the room chat (owner, 28 Dec 2026: "ekranda çıkan sonucu oda sohbetine yazacağız"). Both read `duelOf`, so
// they can't name different winners.
import { roomById } from '@/data/mock';
import { compact } from '@/lib/compact';
import { computeAwards, modeLabel, roomTitle, type PkSession, type TeamId } from '@/lib/pk';

/** One side of the duel: a person (Normal PK), a team with its best scorer, or a room. */
export type Side = { name: string; points: number; uid?: string; cover?: { uri?: string; seed: string }; team?: TeamId } | null;

/** Who stands left (pink) and right (blue), and which of them won ('left' | 'right' | 'tie' | 'none'). */
export function duelOf(pk: PkSession, nameOf: (uid: string) => string) {
  const r = pk.result;
  if (!r) return { left: null as Side, right: null as Side, won: 'none' as const };
  if (pk.mode === 'solo') {
    const [a, b] = r.ranking;
    const left: Side = a ? { name: nameOf(a.userId), points: a.points, uid: a.userId } : null;
    const right: Side = b ? { name: nameOf(b.userId), points: b.points, uid: b.userId } : null;
    return { left, right, won: r.winners.length === 1 ? ('left' as const) : r.winners.length > 1 ? ('tie' as const) : ('none' as const) };
  }
  const side = (id: TeamId): Side => {
    const t = pk.teams.find((x) => x.id === id)!;
    const points = id === 'red' ? r.red : r.blue;
    if (pk.kind === 'cross') {
      const room = roomById(t.roomId);
      return { name: roomTitle(t.roomId), points, cover: { uri: room?.cover, seed: t.roomId }, team: id };
    }
    const mvp = r.ranking.find((x) => x.teamId === id && x.points > 0);
    return { name: t.name, points, uid: mvp?.userId, team: id };
  };
  return { left: side('red'), right: side('blue'), won: r.winner === 'red' ? ('left' as const) : r.winner === 'blue' ? ('right' as const) : r.winner === 'tie' ? ('tie' as const) : ('none' as const) };
}

const MEDALS = ['🥇', '🥈', '🥉'];
/**
 * The result as one chat message: the winner first (all a one-line chat shows), then the ranking (Normal PK: the first
 * three people who scored; otherwise the two sides) and the two crowns. Null while there is no result (running or cancelled).
 */
export function pkResultLine(pk: PkSession, nameOf: (uid: string) => string): string | null {
  const r = pk.result;
  if (!r) return null;
  const label = modeLabel(pk);
  const { left, right, won } = duelOf(pk, nameOf);
  const winner = won === 'left' ? left : won === 'right' ? right : null;
  const lines = [winner ? `🏆 ${label} bitti · Kazanan: ${winner.name}` : won === 'tie' ? `🤝 ${label} bitti · Berabere` : `🏁 ${label} bitti · Kazanan yok`];
  // A ranking, one under another (owner, 28 Dec 2026); equal points share their medal.
  const people = r.ranking.filter((x) => x.points > 0);
  if (people.length) {
    const rows = pk.mode === 'solo' ? people.slice(0, 3).map((x) => ({ name: nameOf(x.userId), points: x.points })) : [left!, right!].sort((x, y) => y.points - x.points);
    for (const x of rows) lines.push(`${MEDALS[rows.findIndex((y) => y.points === x.points)]} ${x.name} · ${compact(x.points)}`);
  }
  const { topSender, topRecipient } = r.awards ?? computeAwards(pk);
  if (topSender) lines.push(`🎁 En Çok Atış Yapan: ${nameOf(topSender.userId)} · ${compact(topSender.points)}`);
  if (topRecipient) lines.push(`👑 En Çok Atışı Alan: ${nameOf(topRecipient.userId)} · ${compact(topRecipient.points)}`);
  return lines.join('\n');
}
