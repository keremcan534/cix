// Yayıncı görevleri (owners, 30 Dec 2026): what a streamer may do in a day, a week and a month for diamonds that never count
// for the weekly bonus. Pure: no database, so the registry and the tests import it. The counting and the paying:
// host-tasks.mjs.
import { trDay, periodOf } from './diamond-ledger-rules.mjs';
import { addDays } from './host-bonus-rules.mjs';

export const TASK_PERIODS = Object.freeze(['day', 'week', 'month']);
export const PERIOD_LABEL = Object.freeze({ day: 'Günlük', week: 'Haftalık', month: 'Aylık' });

/** A match (Hemen Tanış) counts from this many seconds: a free one is cut at match_free_seconds (58 by default). */
export const MATCH_SECONDS = 45;
/** Minutes a call must last to count as one call. */
const CALL_MINUTES = 3;

/**
 * Every task. `area`: what is counted; `unit`: how the goal is counted ('min' minutes, 'day' days with at least `least`
 * minutes, 'call' calls of at least `least` minutes, 'person' different people, 'post' days with a post); `easy`: one of the
 * low ones. The owners' table (30 Dec 2026), then the easy ones they asked for.
 */
const T = (id, period, area, unit, goal, reward, x = {}) => Object.freeze({ id, period, area, unit, goal, reward, least: null, easy: false, ...x });
export const HOST_TASKS = Object.freeze([
  T('d_mic_easy', 'day', 'mic', 'min', 15, 10, { easy: true }),
  T('d_mic', 'day', 'mic', 'min', 120, 50),
  T('d_cam', 'day', 'cam', 'min', 30, 50),
  T('d_voice', 'day', 'voice', 'call', 1, 40, { least: CALL_MINUTES }),
  T('d_video', 'day', 'video', 'call', 1, 50, { least: CALL_MINUTES }),
  T('d_match_easy', 'day', 'match', 'person', 1, 10, { easy: true }),
  T('d_match', 'day', 'match', 'person', 2, 30),
  T('d_msg_easy', 'day', 'msg', 'person', 1, 5, { easy: true }),
  T('d_msg', 'day', 'msg', 'person', 5, 30),
  T('d_gift_easy', 'day', 'gift', 'person', 1, 10, { easy: true }),
  T('d_gift', 'day', 'gift', 'person', 3, 50),
  T('d_moment', 'day', 'moment', 'post', 1, 5, { easy: true }),

  T('w_mic_easy', 'week', 'mic', 'day', 3, 50, { least: 30, easy: true }),
  T('w_mic', 'week', 'mic', 'day', 5, 500, { least: 120 }),
  T('w_cam', 'week', 'cam', 'min', 180, 300),
  T('w_voice', 'week', 'voice', 'min', 30, 250),
  T('w_video', 'week', 'video', 'min', 20, 300),
  T('w_match', 'week', 'match', 'person', 10, 150),
  T('w_msg_easy', 'week', 'msg', 'person', 5, 30, { easy: true }),
  T('w_msg', 'week', 'msg', 'person', 20, 200),
  T('w_gift', 'week', 'gift', 'person', 10, 300),
  T('w_moment', 'week', 'moment', 'post', 3, 30, { easy: true }),

  T('m_mic_easy', 'month', 'mic', 'day', 10, 200, { least: 30, easy: true }),
  T('m_mic', 'month', 'mic', 'day', 20, 2000, { least: 120 }),
  T('m_cam', 'month', 'cam', 'min', 720, 1000),
  T('m_voice', 'month', 'voice', 'min', 120, 800),
  T('m_video', 'month', 'video', 'min', 90, 1000),
  T('m_match', 'month', 'match', 'person', 40, 400),
  T('m_msg', 'month', 'msg', 'person', 60, 500),
  T('m_gift', 'month', 'gift', 'person', 30, 1000),
  T('m_moment', 'month', 'moment', 'post', 10, 100, { easy: true }),
]);
export const TASK_BY_ID = new Map(HOST_TASKS.map((t) => [t.id, t]));

/** What a task's goal may be at most (a goal nobody can reach is a typing mistake), by unit and period. */
const GOAL_MAX = {
  min: { day: 720, week: 5000, month: 20_000 },
  day: { week: 7, month: 28 },
  post: { day: 1, week: 7, month: 28 },
  call: { day: 50 },
  person: { day: 200, week: 1000, month: 3000 },
};
export const goalMax = (t) => GOAL_MAX[t.unit][t.period];
/** The most one task may give, by period: a slip of the hand can't pay a hundred times the plan. */
export const REWARD_MAX = Object.freeze({ day: 1000, week: 10_000, month: 50_000 });
export const CONDITION_MAX = 10_000_000;

/** The setting's default: closed; the tasks as the owners gave them; weekly and monthly rewards ask for an earning. */
export const HOST_TASKS_DEFAULT = Object.freeze({
  on: false,
  minWeek: 1000,
  minMonth: 5000,
  tasks: Object.freeze(Object.fromEntries(HOST_TASKS.map((t) => [t.id, Object.freeze({ on: true, goal: t.goal, reward: t.reward, ...(t.unit === 'day' && { least: t.least }) })]))),
});

/** The tasks in effect: HOST_TASKS with the setting's goal, reward and least; only the open ones, camera only with the video seats. */
export function openTasks(s, { video = false } = {}) {
  if (!s?.on) return [];
  return HOST_TASKS.filter((t) => s.tasks[t.id]?.on && (t.area !== 'cam' || video)).map((t) => {
    const x = s.tasks[t.id];
    return { ...t, goal: x.goal, reward: x.reward, least: x.least ?? t.least };
  });
}

/** The earning a period's rewards ask for (0: none). */
export const minOf = (s, period) => (period === 'week' ? s.minWeek : period === 'month' ? s.minMonth : 0);

/**
 * How much of task `t` is done, from what was counted in its period: { days: [{ mic, cam }] (minutes, one a day), calls:
 * { voice: [seconds…], video: […] }, match, msg, gift (people), moment (days) }.
 */
export function doneOf(t, m) {
  if (t.area === 'mic' || t.area === 'cam') {
    if (t.unit === 'day') return m.days.filter((d) => d[t.area] >= t.least).length;
    return m.days.reduce((n, d) => n + d[t.area], 0);
  }
  if (t.area === 'voice' || t.area === 'video') {
    const list = m.calls[t.area];
    if (t.unit === 'call') return list.filter((s) => s >= t.least * 60).length;
    return Math.floor(list.reduce((n, s) => n + s, 0) / 60);
  }
  return m[t.area];
}

/** The period of kind `kind` that `at` falls in: { period, start, end, from, to }. */
export const periodAt = (kind, at = Date.now()) => periodOf(kind, trDay(at));
/** The one before `p`. */
export const periodBefore = (p) => periodOf(p.period, addDays(p.start, -1));
