// A server room on the room screen (lib/live): the room's presence model (lib/room-presence) follows the real
// voice connection instead of the demo's simulated people. Everyone connected to the room's LiveKit room is in
// it; the mic each one sits on is their own `seat` attribute; talking rings follow LiveKit's active speakers.
// The people already connected when this phone comes in join its presence too, but as people who were here first
// (lib/room-entrance PeerJoin.fresh false): only someone who comes in after me is an entrance (a line, their effect).
// Coming back into a room, or my own connection coming back, writes no line for anyone (the first list of each
// connection is a silent baseline), and someone whose connection drops for less than 15 s gets no line at all
// (lib/room-entrance peerStep, Güncelleme 7 madde 14).
// Returns who has switched their mic off, so their seat shows it on every phone.
// My own seat goes out the same way, so every phone draws the same mics. When the owner or an admin moves me or
// takes me off a mic (server/api/rooms.mjs), the server changes that attribute and this phone follows it.
import { useEffect, useMemo, useRef, useState } from 'react';

import { getRoom, join, leave, leaveSeat, takeSeat } from '@/lib/room-presence';
import { rememberUser, refreshWallet, toLocal } from '@/lib/live';
import { nameKnown, peerName } from '@/lib/live/peer-name';
import { getLivePeers, getTalking, onServerSeat, onSignal, onTalking, publishSeat, useLivePeers, type RoomSignal } from '@/lib/live/room-bus';
import { WALLET_GIFT_GAP_MS, coalesce } from '@/lib/live/pace';
import { seatWinners } from '@/lib/live/seat-claims';
import { reportMarkEvent } from '@/lib/mark-store';
import { newPeerLog, peerBye, peerStep, type PeerJoin } from '@/lib/room-entrance';

type Hooks = {
  /** Someone is now in the room (their local id and name; `join` says what it shows: lib/room-entrance entranceView). */
  onJoin: (uid: string, name: string, join: PeerJoin) => void;
  /**
   * Their "odadan ayrıldı" line is due: they went out RETURN_MS ago and haven't come back (lib/room-entrance peerStep).
   * They left the room's presence when they went.
   */
  onLeave: (uid: string, name: string) => void;
  /** A chat line another phone sent here, or a gift the server announced. `from` is the sender's local id. */
  onSignal: (from: string, msg: RoomSignal) => void;
  /** Who talks now (local ids); not a state of the screen (lib/live/talkers). */
  setSpeaking: (ids: Set<string>) => void;
  /** The owner or an admin put me on this mic (null = took me off); presence already follows. */
  onServerSeat?: (seat: number | null) => void;
};

/**
 * A gift to me moved my balance: read it, but a burst of gifts (a PK, a combo) makes one read at once and one more
 * when the burst's gap ends, not one per gift (the Gelir locks follow each read that saw the diamonds move).
 */
const walletAfterGift = coalesce(() => void refreshWallet().catch(() => {}), WALLET_GIFT_GAP_MS);

export function useLiveRoomSync(roomId: string, enabled: boolean, mySeat: number | null, hooks: Hooks) {
  const { peers, meJoinedAt } = useLivePeers(roomId);
  const hooksRef = useRef(hooks);
  useEffect(() => {
    hooksRef.current = hooks;
  });
  // This visit's view of the people (lib/room-entrance peerStep): which connection the presence follows, who left
  // when, whose "odadan ayrıldı" line still waits. A new room screen starts afresh, so coming back writes nothing.
  const log = useRef(newPeerLog());
  useEffect(() => {
    log.current = newPeerLog();
  }, [roomId]);
  // A held line falls due: look again then.
  const [due, setDue] = useState(0);
  const dueTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (dueTimer.current) clearTimeout(dueTimer.current);
    },
    [],
  );

  // Presence and mics follow the connected phones. Also each time someone starts or stops talking, without a render:
  // the rings move, and a mic presence could not give them the first time is tried again.
  useEffect(() => {
    const sync = () => {
      if (!enabled || !getRoom(roomId)) return;
      const { peers, meJoinedAt } = getLivePeers(roomId);
      // Their name as this phone knows it, not the one their connection says now (a modified app can change that at
      // will: lib/live/peer-name); the connection's only stands in for someone not named yet.
      for (const p of peers) if (!nameKnown(p.identity)) rememberUser({ id: p.identity, name: p.name });
      const here = new Map(peers.map((p) => [toLocal(p.identity), { ...p, name: peerName(p.identity, p.name) }]));
      here.delete('me'); // my own account on a second phone: not shown twice
      const now = Date.now();
      const step = peerStep(log.current, getRoom(roomId)!.members, here, meJoinedAt, now);
      log.current = step.log;
      for (const l of step.lines) hooksRef.current.onLeave(l.uid, l.name);
      for (const uid of step.leaves) leave(roomId, uid);
      for (const j of step.joins) if (join(roomId, j.uid).ok) hooksRef.current.onJoin(j.uid, j.name, j.join);
      if (dueTimer.current) clearTimeout(dueTimer.current);
      dueTimer.current = step.next === null ? null : setTimeout(() => setDue((n) => n + 1), Math.max(0, step.next - now) + 50);
      // While I'm connecting the list is empty or old: the mics stay as they are.
      // Two on one mic: every phone draws the same one of them (lib/live/seat-claims), the other on no mic.
      if (meJoinedAt > 0) {
        const wins = seatWinners(here, getRoom(roomId)!.seats);
        // Off first: a mic someone left, or lost to another, is free before anyone is put on it.
        for (const [uid, p] of here) {
          const r = getRoom(roomId)!;
          const at = r.seats.indexOf(uid);
          if (at >= 0 && (p.seat === null || p.seat !== at || wins.get(at) !== uid)) leaveSeat(roomId, uid);
        }
        for (const [s, uid] of wins) {
          const r = getRoom(roomId)!;
          if (!r.members.includes(uid) || r.seats[s] === uid) continue;
          const holder = r.seats[s];
          // Someone still drawn here without claiming it now (not listed, or their claim not read yet) gives way.
          if (holder && holder !== 'me') leaveSeat(roomId, holder);
          takeSeat(roomId, uid, s);
        }
      }
      const { ids, me } = getTalking(roomId);
      const talking = new Set(ids.map(toLocal));
      if (me) talking.add('me');
      hooksRef.current.setSpeaking(talking);
    };
    sync();
    return onTalking(sync);
  }, [enabled, roomId, peers, meJoinedAt, due]);

  // My mic, for the other phones.
  useEffect(() => {
    if (enabled) publishSeat(mySeat);
  }, [enabled, mySeat]);
  useEffect(() => () => void (enabled && publishSeat(null)), [enabled]);

  // A seat the server set for me: presence follows, and the mic effect above then has nothing new to publish.
  useEffect(() => {
    if (!enabled) return;
    return onServerSeat(roomId, (seat) => {
      const r = getRoom(roomId);
      if (!r) return;
      // The mic is mine by the server's word: someone still drawn there has left it (their move not read here yet).
      const holder = seat === null ? null : r.seats[seat];
      if (holder && holder !== 'me') leaveSeat(roomId, holder);
      if (seat === null || !takeSeat(roomId, 'me', seat).ok) leaveSeat(roomId, 'me');
      hooksRef.current.onServerSeat?.(seat === null || getRoom(roomId)!.seats[seat] !== 'me' ? null : seat);
    });
  }, [enabled, roomId]);

  // Chat lines from the other phones and gifts the server announced. A gift to me also changed my balance on
  // the server: read it now. My own gift was already drawn when the server said it was paid (no second time).
  useEffect(() => {
    if (!enabled) return;
    return onSignal(roomId, (from, msg) => {
      const sender = toLocal(from);
      // "Odadan çık" on their phone: their leave, coming right after, is a walk-out (lib/room-entrance peerBye).
      if (msg.t === 'bye') {
        if (sender !== 'me') log.current = peerBye(log.current, sender, Date.now());
        return;
      }
      const gift = msg.t === 'gift' || msg.t === 'lucky';
      // Profil izleri: a mark left or cleaned, my own gifts' too (the photos change on every phone; lib/mark-store).
      if (msg.t === 'gift' && msg.mark) reportMarkEvent({ room: roomId, eventId: msg.eventId, from, to: msg.to[0], news: msg.mark });
      // My own gifts (Şanslı too) and paid Hareketli were drawn when the server said they were paid (no second time).
      if ((gift || msg.t === 'fx') && sender === 'me') return;
      // So was my own Rütbe emoji, once the server took it (lib/live/rank-emoji).
      if (msg.t === 'rankEmoji' && sender === 'me') return;
      if (gift && msg.to.some((t) => toLocal(t) === 'me')) walletAfterGift();
      hooksRef.current.onSignal(sender, msg);
    });
  }, [enabled, roomId]);

  return useMemo(() => new Set(enabled ? peers.filter((p) => !p.micOn).map((p) => toLocal(p.identity)) : []), [enabled, peers]);
}
