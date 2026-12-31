// Hemen Tanış in a live build (/eslesme): random voice or video matches on the server (lib/live/one-on-one).
// The server pairs, charges and ends; this screen picks the mode, waits in the queue (asking every few seconds,
// or the server drops me), and shows the match. Non-streamers get a few free matches a day (each a short one);
// after that every minute is charged. The first use asks for an 18+ confirmation (kept on this phone).
// Leaving the screen leaves the queue and ends the match. A man nobody joins in 40 seconds sees "Şu an müsait kimse yok"
// with who is online; "Başka biriyle tanış" after an unanswered call opens this screen already searching (takeMatchAsk).
import { useEffect, useRef, useState } from 'react';

import { CallStage, Ctrl } from '@/components/call-stage';
import { MatchLobby } from '@/components/match-lobby';
import { OnlinePeople } from '@/components/online-people';
import { callMediaId, joinCallMedia, leaveCallMedia, useRejoin } from '@/lib/call-media';
import {
  callToken,
  currentCall,
  dismissCall,
  dropMatchAnswer,
  endCall,
  endText,
  isOpen,
  joinMatch,
  leaveMatch,
  matchState,
  MODE_NAME,
  otherId,
  outOfCoins,
  quitMatch,
  refusal,
  stillLive,
  useCall,
  useEnding,
  type CallMode,
  type CallView,
  type MatchAnswer,
  type MatchRights,
} from '@/lib/live/one-on-one';
import { heldCall, useHeldCall } from '@/lib/live/call-session';
import { takeMatchAsk } from '@/lib/live/match-ring';
import { useKeepAwakeWhileFocused } from '@/lib/keep-awake-focus';
import { adultSaid, sayAdult } from '@/lib/match-adult';
import { useApp } from '@/store';

/** The queue forgets a phone that doesn't ask for 12 s (server/api/one-on-one.mjs QUEUE_S). */
const POLL_MS = 2_500;

type Phase = 'pick' | 'waiting' | 'matched';

export function LiveMatch() {
  const { me, settings } = useApp();
  const current = useCall();
  const [adult, setAdult] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<Phase>('pick');
  const [mode, setMode] = useState<CallMode>('voice');
  const [rights, setRights] = useState<MatchRights | null>(null);
  const [error, setError] = useState<{ text: string; coins: boolean } | null>(null);
  const [matchId, setMatchId] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  // A streamer whose 40 seconds of cards brought nobody waits on; the screen says so (the server's `quiet`).
  const [quiet, setQuiet] = useState(false);
  // Nobody joined in the ring's 40 seconds (the server's answer): the kind I waited for.
  const [nobody, setNobody] = useState<CallMode | null>(null);
  // "Başka biriyle tanış": starts by itself once the 18+ question and my rights are known.
  // Read once the screen is up: a first draw that React drops and starts again would lose it.
  const [ask, setAsk] = useState<CallMode | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setAsk(takeMatchAsk()), []);
  const held = useHeldCall();
  // A match I joined from its card while this screen was in front (components/incoming-call): shown here. One the call
  // screen holds is not this screen's.
  if (current?.kind === 'match' && isOpen(current) && current.id !== matchId && held?.id !== current.id) {
    setMatchId(current.id);
    setPhase('matched');
    setNobody(null);
  }
  // My match as last seen (the store moves on once another call rings).
  const [kept, setKept] = useState<CallView | null>(null);
  if (current && current.id === matchId && current !== kept) setKept(current);
  const match = matchId && kept?.id === matchId ? kept : null;
  const phaseRef = useRef(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  // Asleep, the phone stops asking and the server drops it from the queue.
  useKeepAwakeWhileFocused('eslesme', phase === 'waiting');
  // False once the screen is gone: an answer still on its way then has no screen to show its match.
  const alive = useRef(true);

  // Every match answer comes here. One that arrives after the screen is gone ends the match it brought and leaves the
  // queue it joined, as leaving the screen does; kept, the match would go on unseen and be paid for.
  const answer = (r: MatchAnswer) => {
    if (!alive.current) return void dropMatchAnswer(r).catch(() => {});
    setRights(r.rights);
    setQuiet(r.state === 'waiting' && r.quiet === true);
    // Joined from its card on another screen: the call screen has it.
    if (r.call && heldCall()?.id === r.call.id) return setPhase('pick');
    if (r.nobody) setNobody(modeRef.current);
    if (r.state === 'matched' && r.call) {
      setNobody(null);
      setMatchId(r.call.id);
      setPhase('matched');
    } else if (r.state === 'waiting') setPhase('waiting');
    else if (phaseRef.current === 'waiting') setPhase('pick');
  };

  useEffect(() => {
    void adultSaid().then(setAdult);
    void matchState()
      .then(answer)
      .catch(() => {});
  }, []);

  // Waiting: ask every few seconds (the server pairs me with whoever comes, or keeps me in the queue).
  useEffect(() => {
    if (phase !== 'waiting') return;
    const t = setInterval(() => void matchState().then(answer).catch(() => {}), POLL_MS);
    return () => clearInterval(t);
  }, [phase]);

  // Matched and live: join the voice and video. Over: leave them.
  const joined = useRef<number | null>(null);
  const joinedTurn = useRef(0);
  // Hung up here but not yet heard by the server: over for this phone already.
  const ending = useEnding();
  const status = match && ending === match.id ? 'ending' : match?.status;
  const { turn, missed } = useRejoin(match?.id ?? null, status === 'live');
  useEffect(() => {
    if (!match) return;
    if (status === 'live' && (joined.current !== match.id || joinedTurn.current !== turn)) {
      const id = match.id;
      joined.current = id;
      joinedTurn.current = turn;
      // Only while the screen is here and the match still live: a token that comes after the back button or the
      // match's end would join after their leave (which had nothing to leave yet), and stay joined.
      void callToken(id)
        .then((token) => (alive.current && stillLive(id) ? joinCallMedia(id, token, match.mode === 'video', otherId(match)) : undefined))
        .catch(missed);
    }
    if (status === 'ending') {
      joined.current = null;
      leaveCallMedia();
    } else if (status && !isOpen(match)) {
      leaveCallMedia();
      void matchState()
        .then((r) => setRights(r.rights))
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, match?.id, turn]);

  // Leaving the screen: out of the queue, the match ends.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // Only this screen's own match: a direct call made small (answered while this screen stayed below) goes on.
      if (joined.current !== null && callMediaId() === joined.current) leaveCallMedia();
      const c = currentCall();
      // A match the call screen holds (joined from its card elsewhere) goes on there.
      if (c && heldCall()?.id === c.id) return;
      if (c?.kind === 'match' && isOpen(c)) void endCall(c.id);
      // The server may have paired me a moment ago without my phone knowing: the leave ends such a match too.
      else if (phaseRef.current === 'waiting') void quitMatch().catch(() => {});
      if (c?.kind === 'match') dismissCall(c.id);
    };
  }, []);

  const start = async (m: CallMode) => {
    if (starting) return;
    setMode(m);
    setError(null);
    setNobody(null);
    setStarting(true);
    try {
      if (matchId) dismissCall(matchId);
      setMatchId(null);
      answer(await joinMatch(m));
    } catch (e) {
      setError(refusal(e));
      setPhase('pick');
    } finally {
      setStarting(false);
    }
  };
  const cancel = () => {
    setPhase('pick');
    void leaveMatch()
      .then(answer)
      .catch(() => {});
  };
  const end = () => match && isOpen(match) && void endCall(match.id);
  const next = async () => {
    // Not ended yet (no connection): asking for the next one would bring this one back.
    if (match && isOpen(match) && !(await endCall(match.id))) return;
    void start(match?.mode ?? mode);
  };

  const minor = me.age > 0 && me.age < 18;
  useEffect(() => {
    if (!ask || adult !== true || minor || !rights || phase !== 'pick') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAsk(null);
    void start(ask);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask, adult, minor, rights, phase]);

  if (match?.status === 'live') {
    return <CallStage call={match} onEnd={end} extra={<Ctrl icon="play-skip-forward" label="Sıradaki" onPress={() => void next()} />} />;
  }

  const waiting = phase === 'waiting';
  return (
    <MatchLobby
      avatar={me.avatar}
      waiting={waiting}
      nobody={waiting ? null : nobody}
      people={<OnlinePeople />}
      status={waiting ? (quiet ? 'Henüz katılan olmadı. Sıradasın, biri gelince hemen bağlanırsın.' : `${MODE_NAME[mode]} · sana uygun biri aranıyor…`) : match ? endText(match) : 'Rastgele biriyle sesli ya da görüntülü tanış'}
      still={settings.reduceMotion || settings.effectsOff}
      gate={minor ? 'minor' : adult === false ? 'adult' : adult === null ? 'loading' : null}
      rights={rights}
      busy={starting}
      error={error}
      topUp={!waiting && !nobody && !!match && match.iPay && outOfCoins(match)}
      onAccept={() => (setAdult(true), sayAdult())}
      onStart={(m) => void start(m)}
      onCancel={cancel}
    />
  );
}
