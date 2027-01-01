// Live mode background sync (lib/live): while signed in, keeps the balance and the Gelir locks in step with the
// server (a gift someone sends from another phone shows up here within seconds), polls direct messages and
// passes on the contact filter's refusals made on this phone, and tells me about new followers. On signing in it also takes the server's follow
// and block lists (a reinstall or a new sign-in starts from them). An open chat reads its own thread more often
// (lib/live/messages useLiveThread).
// Mounted once above the stack (app/_layout); renders nothing and does nothing without a server address.
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { showAlert } from '@/lib/alert';
import { SignInAgain, SignedInElsewhere, countContactRefusal, endedElsewhere } from '@/lib/api';
import { onContactRefusal } from '@/lib/contact-filter';
import { isCoinNotice, playCoinSound } from '@/lib/coin-sound';
import { liveMode, liveSignIn, message, refreshEarnings, refreshWallet, toServer } from '@/lib/live';
import { signInRetryMs } from '@/lib/live/requests';
import { resumePurchases } from '@/lib/live/billing';
import { resumeVip } from '@/lib/live/vip';
import { loadBlocks, loadFollowing } from '@/lib/live/blocks';
import { checkNewFollowers } from '@/lib/live/follows';
import { checkLevelDrops } from '@/lib/live/level-drops';
import { loadNotifyPrefs } from '@/lib/live/notify-prefs';
import { checkRoomInvites } from '@/lib/live/room-social';
import { lineOpen, onLine, startLiveLine } from '@/lib/live/live-line';
import { refreshVisitors, visitLineNotice } from '@/lib/live/visitors';
import { takeGlobalGiftEvent } from '@/lib/live/global-gift';
import { takeRoomLevelEvent } from '@/lib/live/room-level-news';
import { takeWinEvent } from '@/lib/live/win-news';
import { markThreadChanged, pollMessages } from '@/lib/live/messages';
import { loadPrivacy } from '@/lib/live/privacy';
import { refreshSpendLimit } from '@/lib/live/spend-limit';
import { onBag, refreshBag } from '@/lib/live/bag';
import { onRank, refreshRank } from '@/lib/live/rank';
import { daysLeftOf } from '@/lib/rank-core';
import { settleWithdrawals } from '@/lib/live/withdraw';
import { startRoomActivity, stopRoomActivity } from '@/lib/live/room-activity';
import { FOLLOW_READ_GAP_MS, SYNC_CHECK_MS, SYNC_DROPS_MS, SYNC_SLOW_MS, coalesce, syncLineRuns, syncPacer } from '@/lib/live/pace';
import { startPush } from '@/lib/push';
import { useApp } from '@/store';

export function LiveSync() {
  const app = useApp();
  // Read by the timer, which outlives a render.
  const appRef = useRef(app);
  useEffect(() => {
    appRef.current = app;
  });
  const name = app.me.name;

  // Room and group chats, moments, room polls … are refused on this phone and never reach the server, so the
  // refusal is reported for the moderators' count: its kind, place, text and room (staff read the lines that
  // brought an automatic mute). Best effort.
  useEffect(() => {
    if (!liveMode()) return;
    return onContactRefusal((r) => void countContactRefusal(r.category, r.place, r.text, r.room, r.to ? toServer(r.to) : null).catch(() => {}));
  }, []);

  // Dinamik oda sıralaması: what I do in my room, reported about every minute (lib/live/room-activity).
  useEffect(() => {
    if (!liveMode()) return;
    startRoomActivity();
    return stopRoomActivity;
  }, []);

  // Every read of Çantam (signing in, the screen coming to the front) adds what the server gave me to my items.
  useEffect(() => {
    if (!liveMode()) return;
    return onBag((bag, started) => appRef.current.takeServerItems(bag.items, bag.at, started));
  }, []);

  // My Rütbe as the server has it (lib/live/rank): it ends here when it ends there, a staff grant or a purchase on
  // another phone shows up, and a suspended one gives no rights on this phone either.
  useEffect(() => {
    if (!liveMode()) return;
    return onRank((r) => appRef.current.takeServerRank({ tier: r.status === 'active' ? r.tier : 0, days: r.status === 'active' ? daysLeftOf(r.expiresAt) : 0 }));
  }, []);

  useEffect(() => {
    if (!liveMode()) return;
    let alive = true;
    let signedIn = false;
    // The timer and a return to the foreground can fire together: two runs at once would read the same
    // "last seen" message id and add the same messages twice.
    let running = false;
    let again = false;
    let resumed = false;
    let invitesDue = false;
    let dropsDue = false;
    // Tek cihaz (server/api/single-device.mjs): the account signed in on another phone. This one leaves the room and
    // goes to the welcome screen at once (the room, the call and the line end with the signed-in screens).
    let toldElsewhere = false;
    const signedOutElsewhere = () => {
      signedIn = false;
      if (!alive || !appRef.current.loggedIn || toldElsewhere) return;
      toldElsewhere = true;
      appRef.current.logout();
      showAlert('Başka bir cihazdan giriş yapıldı', 'Hesabına başka bir cihazdan giriş yapıldığı için bu cihazda oturumun kapandı. Devam etmek için yeniden giriş yap.');
    };
    // When the timer runs next (lib/live/pace): about a minute while the live line is open (it nudges a run the
    // moment something happens) and in the background (the line is closed there, and a room's keep-alive keeps
    // this timer going); while the line is down in the app, 3 s at first, then slower up to 30 s.
    const pace = syncPacer();
    const state = () => ({ active: AppState.currentState === 'active', lineOpen: lineOpen() });
    // Failed sign-ins in a row, and when the next may be tried (signInRetryMs).
    let signInFails = 0;
    let signInAfter = 0;
    // My followers, read at once for a follow on the line, then at most once more per FOLLOW_READ_GAP_MS however
    // many follow: the list is up to 500 people.
    const followers = coalesce(() => {
      if (alive) void checkNewFollowers((n) => alive && appRef.current.notify(n)).catch(() => {});
    }, FOLLOW_READ_GAP_MS);
    // The connection or the app is back: a payment whose server answer was lost gets it now, as its alert promised.
    const resumePaid = () => {
      if (!signedIn) return;
      resumePurchases();
      resumeVip();
    };
    const run = async () => {
      // A nudge from the live line while a run is going: one more run right after it, so nothing waits a tick.
      if (running) {
        again = true;
        return;
      }
      if (!signedIn && Date.now() < signInAfter) return;
      running = true;
      pace.ran(Date.now(), state());
      try {
        if (!signedIn) {
          try {
            await liveSignIn(name);
          } catch (e) {
            signInFails += 1;
            signInAfter = Date.now() + signInRetryMs(signInFails);
            throw e;
          }
          signInFails = 0;
          signedIn = true;
          // Calls ring and messages arrive while the app is closed (lib/push; off until the build has Firebase).
          void startPush();
          // A Play purchase whose server answer was lost last time is verified now (coin packs and the Abonelik).
          resumePurchases();
          resumeVip();
          // Follows and blocks are kept on the server; one failing leaves this phone's list as it is.
          void loadFollowing()
            .then((ids) => alive && appRef.current.takeServerSocial({ following: ids }))
            .catch(() => {});
          void loadBlocks()
            .then((ids) => alive && appRef.current.takeServerSocial({ blocked: ids }))
            .catch(() => {});
          // So are the Gizlilik and "Kimler ulaşabilir" choices (lib/live/privacy).
          void loadPrivacy((k, v) => alive && appRef.current.setSetting(k, v)).catch(() => {});
          // And Ayarlar › Bildirimler: the switches and the snooze the server applies to pushes (lib/live/notify-prefs).
          void loadNotifyPrefs({ put: (k, v) => alive && appRef.current.setSetting(k, v), types: (p) => alive && appRef.current.patchNotifyTypes(p) }).catch(() => {});
          await refreshEarnings();
          // The daily spending limit, so the store's own check knows it before the first spend (lib/live/spend-limit).
          void refreshSpendLimit();
          // Çantam on the server: rewards and staff gifts this phone didn't know (lib/live/bag; the store takes them).
          void refreshBag();
          // My Rütbe (lib/live/rank; the store takes the tier and days).
          void refreshRank();
          // Both were just read: their slower reads below count from now.
          pace.slow(Date.now(), state(), 'earnings', SYNC_SLOW_MS, true);
          pace.slow(Date.now(), state(), 'rank', SYNC_SLOW_MS, true);
        } else {
          // A rejected withdrawal gives diamonds back: known before the balance is read, so it isn't a gift.
          await settleWithdrawals().catch(() => {});
          await refreshWallet();
          // The slower reads go by the clock (lib/live/pace SYNC_SLOW_MS), not by runs: the live line starts a run for
          // each event, so a busy chat would read them every few messages.
          if (pace.slow(Date.now(), state(), 'earnings', SYNC_SLOW_MS)) await refreshEarnings();
          if (pace.slow(Date.now(), state(), 'rank', SYNC_SLOW_MS)) void refreshRank();
        }
        if (alive) await pollMessages(appRef.current);
        // New followers are noticed here as well (push may be off): now and then, and at once for a follow on the
        // line and on returning to the app.
        if (alive && pace.slow(Date.now(), state(), 'followers', SYNC_SLOW_MS, resumed)) {
          resumed = false;
          followers();
        }
        // Room invites from accounts I follow (server/api/room-social.mjs) and followed rooms opening: each follows its
        // own switch (Davetler, Takip ettiğin odalar açılınca), as the server's push does, not Sosyal.
        if (alive && pace.slow(Date.now(), state(), 'invites', SYNC_SLOW_MS, invitesDue)) {
          invitesDue = false;
          void checkRoomInvites((n, type) => alive && appRef.current.notify(n, { type })).catch(() => {});
        }
        // My level drops (VIP, Cömertlik, Yankı) in the Bildirimler list: an account notice, never muted (lib/live/level-drops).
        if (alive && pace.slow(Date.now(), state(), 'drops', SYNC_DROPS_MS, dropsDue)) {
          dropsDue = false;
          void checkLevelDrops((n) => alive && appRef.current.notify(n, { always: true })).catch(() => {});
        }
      } catch (e) {
        if (e instanceof SignInAgain) {
          // A Google, e-mail or phone account's session ended (signed out on the server, or expired), or a device
          // account's where device sign-in is off: back to the welcome screen.
          signedIn = false;
          if (e instanceof SignedInElsewhere) signedOutElsewhere();
          else if (alive && appRef.current.loggedIn) {
            appRef.current.logout();
            showAlert('Oturumun sona erdi', 'Devam etmek için yeniden giriş yap.');
          }
          return;
        }
        // No network or the server is down: the next tick tries again; the screens keep the last state.
        console.warn(`[canlı] ${message(e)}`);
      } finally {
        running = false;
      }
      if (again && alive) {
        again = false;
        void run();
      }
    };
    const timed = () => {
      if (pace.due(Date.now(), state())) void run();
    };
    void run();
    const t = setInterval(timed, SYNC_CHECK_MS);
    // The live line (lib/live/live-line): a message, follow, gift, bond, family or team note for me is read now.
    // Calls and an open chat listen for their own events (lib/live/one-on-one, useLiveThread). Messages at most once
    // per MESSAGE_RUN_GAP_MS after the first (lib/live/pace syncLineRuns): the line tells of every message, a stranger's too.
    const nudge = syncLineRuns(() => {
      if (alive) void run();
    });
    const stopLine = startLiveLine();
    const offLine = onLine((e) => {
      // A sign-in on another phone ended this session (the server closes this line right after).
      if (e.type === 'signed_out') {
        void endedElsewhere().finally(signedOutElsewhere);
        return;
      }
      // Coins or diamonds taken back (a store refund, a reversed load; server live-line.mjs lineWallet): the balance is
      // read again at once, nothing else.
      if (e.type === 'wallet') {
        void refreshWallet().catch(() => {});
        return;
      }
      // A global gift (lib/live/global-gift): a banner and a chat line, nothing to read again.
      if (takeGlobalGiftEvent(e)) return;
      // A big win or a rocket launch somewhere (lib/live/win-news): a banner, nothing to read again.
      if (takeWinEvent(e)) return;
      // A room somewhere reached a high level (lib/live/room-level-news): a banner.
      if (takeRoomLevelEvent(e)) return;
      // News the screens read on their own (calls, read receipts, the room rocket): nothing to read again here.
      if (e.type === 'call' || e.type === 'match_ring' || e.type === 'message_read' || e.type === 'rocket') return;
      // The family chat changed (server/api/family-chat.mjs): its own screen reads it again; nothing else to read.
      if (e.type === 'family_chat') return;
      // A line of the agency's chat names me (server/api/agency-chat.mjs): that screen reads it, if it is open.
      if (e.type === 'agency_chat') return;
      // Coins came in (a purchase, a load, a Coins Bank sale; server topup-notice.mjs): the cash sound at once and the
      // balance read again; the notice itself is read with the rest below.
      if (isCoinNotice(e)) {
        playCoinSound();
        void refreshWallet().catch(() => {});
      }
      // Someone opened my profile again the same day (no notice then): the lists follow at once, quietly.
      if (e.type === 'visitors') {
        void refreshVisitors(true);
        return;
      }
      // Someone opened my profile (the server tells at most once a day per visitor): the counts and a notice.
      if (e.type === 'visit') {
        void visitLineNotice(typeof e.from === 'string' ? e.from : null)
          .then((n) => alive && appRef.current.notify(n))
          .catch(() => {});
        return;
      }
      // A message taken back (server/api/messages.mjs unsend): its chat is read again even with nothing newer in it, so
      // the photo or words go and the chat list's line says "Bu mesaj geri alındı" without the chat being opened.
      if (e.type === 'message_unsent' && typeof e.from === 'string') markThreadChanged(e.from);
      if (e.type === 'follow' || e.type === 'reconnected') resumed = true;
      if (e.type === 'reconnected') resumePaid();
      if (e.type === 'room_invite' || e.type === 'reconnected') invitesDue = true;
      if (e.type === 'level_drop' || e.type === 'reconnected') dropsDue = true;
      nudge(e.type);
    });
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      resumed = true;
      resumePaid();
      void run();
    });
    return () => {
      alive = false;
      clearInterval(t);
      sub.remove();
      offLine();
      stopLine();
    };
    // Signing in uses the name once; a later rename goes through the profile screen (saveProfile).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
