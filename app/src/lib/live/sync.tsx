// Live mode background sync (lib/live): while signed in, keeps the balance and the Gelir locks in step with the
// server (a gift someone sends from another phone shows up here within seconds), polls direct messages,
// passes on the contact filter's refusals made on this phone, and keeps the bell's Bildirimler count (lib/live/notices).
// On signing in it also takes the server's follow and block lists (a reinstall or a new sign-in starts from them). An
// open chat reads its own thread more often (lib/live/messages useLiveThread). New followers, profile visits and room
// invites are no longer turned into notices on this phone: the server keeps them in Bildirimler (server/api/notices.mjs),
// the same on every phone and while the app is closed.
// Mounted once above the stack (app/_layout); renders nothing and does nothing without a server address.
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { showAlert } from '@/lib/alert';
import { SignInAgain, countContactRefusal } from '@/lib/api';
import { onContactRefusal } from '@/lib/contact-filter';
import { liveMode, liveSignIn, message, refreshEarnings, refreshWallet } from '@/lib/live';
import { resumePurchases } from '@/lib/live/billing';
import { resumeVip } from '@/lib/live/vip';
import { loadBlocks, loadFollowing } from '@/lib/live/blocks';
import { lineOpen, onLine, startLiveLine } from '@/lib/live/live-line';
import { noticeHeard, refreshNoticeCount, resetNotices, setMutedTypes } from '@/lib/live/notices';
import { refreshVisitors } from '@/lib/live/visitors';
import { takeGlobalGiftEvent } from '@/lib/live/global-gift';
import { pollMessages } from '@/lib/live/messages';
import { loadPrivacy } from '@/lib/live/privacy';
import { refreshSpendLimit } from '@/lib/live/spend-limit';
import { onBag, refreshBag } from '@/lib/live/bag';
import { onRank, refreshRank } from '@/lib/live/rank';
import { daysLeftOf } from '@/lib/rank-core';
import { settleWithdrawals } from '@/lib/live/withdraw';
import { startRoomActivity, stopRoomActivity } from '@/lib/live/room-activity';
import { mutedTypes } from '@/lib/notices-core';
import { startPush } from '@/lib/push';
import { useApp } from '@/store';

const TICK_MS = 15_000;
/** While the live line is down nothing nudges the reads, so they run this often instead (lib/live/live-line). */
const LINE_DOWN_TICK_MS = 3_000;

export function LiveSync() {
  const app = useApp();
  // Read by the timer, which outlives a render.
  const appRef = useRef(app);
  useEffect(() => {
    appRef.current = app;
  });
  const name = app.me.name;

  // The types my Bildirim tercihleri mute go with every Bildirimler read, so the bell's count and the list agree.
  const muted = mutedTypes(app.settings).join(',');
  useEffect(() => {
    if (liveMode()) setMutedTypes(muted ? muted.split(',') : []);
  }, [muted]);

  // Room and group chats, moments, room polls … are refused on this phone and never reach the server, so the
  // refusal is reported for the moderators' count: its kind and place only, never the text. Best effort.
  useEffect(() => {
    if (!liveMode()) return;
    return onContactRefusal((r) => void countContactRefusal(r.category, r.place).catch(() => {}));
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
    return onBag((bag) => appRef.current.takeServerItems(bag.items));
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
    let tick = 0;
    let signedIn = false;
    // The timer and a return to the foreground can fire together: two runs at once would read the same
    // "last seen" message id and add the same messages twice.
    let running = false;
    let again = false;
    let resumed = false;
    const run = async () => {
      // A nudge from the live line while a run is going: one more run right after it, so nothing waits a tick.
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        if (!signedIn) {
          await liveSignIn(name);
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
          await refreshEarnings();
          // The daily spending limit, so the store's own check knows it before the first spend (lib/live/spend-limit).
          void refreshSpendLimit();
          // Çantam on the server: rewards and staff gifts this phone didn't know (lib/live/bag; the store takes them).
          void refreshBag();
          // My Rütbe (lib/live/rank; the store takes the tier and days).
          void refreshRank();
          // The bell's Bildirimler count (lib/live/notices).
          void refreshNoticeCount();
        } else {
          // A rejected withdrawal gives diamonds back: known before the balance is read, so it isn't a gift.
          await settleWithdrawals().catch(() => {});
          await refreshWallet();
          if (tick % 4 === 0) await refreshEarnings();
          if (tick % 4 === 0) void refreshRank();
        }
        if (alive) await pollMessages(appRef.current);
        // The Bildirimler count: the live line says when a notice comes (noticeHeard below); while it is down, every
        // minute; and on returning to the app or to the line, whatever came meanwhile.
        if (alive && ((tick % 4 === 0 && !lineOpen()) || resumed)) {
          resumed = false;
          void refreshNoticeCount();
        }
      } catch (e) {
        if (e instanceof SignInAgain) {
          // A Google, e-mail or phone account's session ended (signed out on the server, or expired): back to the welcome screen.
          signedIn = false;
          resetNotices();
          if (alive && appRef.current.loggedIn) {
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
      tick++;
      if (again && alive) {
        again = false;
        void run();
      }
    };
    let lastRun = 0;
    const timed = () => {
      // Every 15 s while the line is open (it nudges a run the moment something happens), every 3 s while it isn't.
      if (Date.now() - lastRun < (lineOpen() ? TICK_MS : LINE_DOWN_TICK_MS) - 500) return;
      lastRun = Date.now();
      void run();
    };
    lastRun = Date.now();
    void run();
    const t = setInterval(timed, LINE_DOWN_TICK_MS);
    // The live line (lib/live/live-line): a message, follow, gift, bond, family or team note for me is read now.
    // Calls and an open chat listen for their own events (lib/live/one-on-one, useLiveThread).
    const stopLine = startLiveLine();
    const offLine = onLine((e) => {
      // The server kept a notice for me in Bildirimler (notices.mjs): the count and an open list read it soon. First,
      // since a missed call ('call') and a family chat mute ('family_chat') stop below.
      if (e.notice === true) noticeHeard();
      // A global gift of my country (lib/live/global-gift): a banner and a chat line, nothing to read again.
      if (takeGlobalGiftEvent(e)) return;
      // An older server's game news: the games left the app (Kasım 2026); nothing to read.
      if (e.type === 'call' || e.type === 'message_read' || e.type === 'rocket' || e.type === 'win') return;
      // The family chat changed (server/api/family-chat.mjs): its own screen reads it again; nothing else to read.
      if (e.type === 'family_chat') return;
      // Someone opened my profile again the same day (no notice then): the lists follow at once, quietly.
      if (e.type === 'visitors') {
        void refreshVisitors(true);
        return;
      }
      // Someone opened my profile (the server tells at most once a day per visitor): the counts; its notice is the
      // server's (Bildirimler, above).
      if (e.type === 'visit') {
        void refreshVisitors(true);
        return;
      }
      if (e.type === 'reconnected') resumed = true;
      void run();
    });
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      resumed = true;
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
