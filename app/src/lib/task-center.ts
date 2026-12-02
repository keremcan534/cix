// Görev Merkezi (app/gorevler, the home tile, the store's checkIn / claimTask / claimStarter): what a build may pay
// and show, kept free of the store and the screens so node --test can check it (tests/task-center.test.ts).
//
// The demo pays its daily check-in and tasks from this phone. A live build gets coins only from the server, and of
// these the server pays one today: the call task (server/api/call-log.mjs, channel odul). The daily check-in, the
// other daily tasks and İlk adımlar have no server reward yet (docs/SUNUCU.md "Ödül jetonu"), so a live build shows
// them as coming soon and never adds their coins on the phone: coins the server didn't credit would vanish at the next
// start and a spend made with them would be refused.
import type { TaskKey } from '@/data/economy';

/** Whether the store may add Görev Merkezi's coins (check-in, tasks, İlk adımlar) to this phone's balance. */
export const paysOnPhone = (live: boolean) => !live;

/** Whether the daily check-in can be claimed: the demo's; a live build has no server reward for it yet ("Yakında"). */
export const checkInOpen = (live: boolean) => !live;

/**
 * Whether a task row is listed: the call task where this build has calls (the demo's, or the server's, which counts and
 * pays it); in a live build no other task, since nothing on the server pays them yet.
 */
export const taskListed = (key: TaskKey, live: boolean, callsOpen: boolean) => (key === 'calls' ? callsOpen : !live);

/** The home tile's red dot: today's check-in still to claim, only where it can be claimed. */
export const tasksDot = (live: boolean, checkedInToday: boolean) => checkInOpen(live) && !checkedInToday;
