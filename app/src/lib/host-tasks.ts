// Yayıncı görevleri (owners, 30 Dec 2026): a streamer's daily, weekly and monthly tasks in Görev Merkezi, paid in diamonds by
// the server (server/api/host-tasks.mjs; GET /api/me/host-tasks). The server counts and says what may be taken; here its
// answer is checked and put in words. Pure, so the node tests load it.

export type TaskPeriod = 'day' | 'week' | 'month';
export type TaskArea = 'mic' | 'cam' | 'voice' | 'video' | 'match' | 'msg' | 'gift' | 'moment';
export type TaskUnit = 'min' | 'day' | 'call' | 'person' | 'post';
export type HostTask = {
  id: string;
  area: TaskArea;
  unit: TaskUnit;
  goal: number;
  /** Minutes a day needs to count ('day'), or a call ('call'). */
  least: number;
  reward: number;
  done: number;
  state: 'open' | 'ready' | 'taken';
};
/** One tab: its days (YYYY-AA-GG, Türkiye), the earning its rewards ask for (0: none) and what was earned so far. */
export type HostTaskPeriod = { start: string; end: string; min: number; earned: number; met: boolean; tasks: HostTask[] };
export type HostTasks = Record<TaskPeriod, HostTaskPeriod>;

export const TASK_PERIODS: readonly TaskPeriod[] = ['day', 'week', 'month'];
const AREAS: readonly TaskArea[] = ['mic', 'cam', 'voice', 'video', 'match', 'msg', 'gift', 'moment'];
const UNITS: readonly TaskUnit[] = ['min', 'day', 'call', 'person', 'post'];

const whole = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

function taskFrom(v: unknown): HostTask | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const goal = whole(r.goal);
  const reward = whole(r.reward);
  const done = whole(r.done);
  const area = AREAS.find((x) => x === r.area);
  const unit = UNITS.find((x) => x === r.unit);
  // A kind of task this app doesn't know yet (a newer server's) is left out: it has no words for it.
  if (typeof r.id !== 'string' || !area || !unit || !goal || !reward || done === null) return null;
  return { id: r.id, area, unit, goal, least: whole(r.least) ?? 0, reward, done: Math.min(done, goal), state: r.state === 'ready' || r.state === 'taken' ? r.state : 'open' };
}

function periodFrom(v: unknown): HostTaskPeriod | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (!isDay(r.start) || !isDay(r.end) || !Array.isArray(r.tasks)) return null;
  const min = whole(r.min) ?? 0;
  const earned = whole(r.earned) ?? 0;
  return { start: r.start, end: r.end, min, earned, met: r.met === true, tasks: r.tasks.map(taskFrom).filter((t): t is HostTask => !!t) };
}

/** The server's answer, or null when the tasks are closed, this person is no streamer, or it is malformed. */
export function parseHostTasks(raw: unknown): HostTasks | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.on !== true || r.eligible !== true) return null;
  const [day, week, month] = [periodFrom(r.day), periodFrom(r.week), periodFrom(r.month)];
  if (!day || !week || !month || !(day.tasks.length + week.tasks.length + month.tasks.length)) return null;
  return { day, week, month };
}

/** The period's tasks as listed: what waits to be taken first, what was taken last; the server's order inside each. */
export const listed = (p: HostTaskPeriod): HostTask[] => (['ready', 'open', 'taken'] as const).flatMap((s) => p.tasks.filter((t) => t.state === s));

/** Rewards waiting in a period, or in all of them. */
export const readyIn = (p: HostTaskPeriod) => p.tasks.filter((t) => t.state === 'ready').length;
export const readyCount = (t: HostTasks) => TASK_PERIODS.reduce((n, k) => n + readyIn(t[k]), 0);

/** The diamonds taken in a period and all it can give. */
export const sums = (p: HostTaskPeriod) => ({
  taken: p.tasks.reduce((n, t) => n + (t.state === 'taken' ? t.reward : 0), 0),
  all: p.tasks.reduce((n, t) => n + t.reward, 0),
});

const DAY_MS = 86_400_000;
/** Whole days left in the period after today, by Türkiye's calendar (0: its last day). */
export const daysLeft = (end: string, now = Date.now()) => Math.max(0, Math.floor((Date.parse(`${end}T23:59:59+03:00`) - now) / DAY_MS));

/** "2 saat", "1 saat 30 dakika", "15 dakika". */
export function minutesText(n: number): string {
  const h = Math.floor(n / 60);
  const m = n % 60;
  if (!h) return `${m} dakika`;
  return m ? `${h} saat ${m} dakika` : `${h} saat`;
}

/** What to do, in a line. */
export function taskTitle(t: Pick<HostTask, 'area' | 'unit' | 'goal' | 'least'>): string {
  const n = t.goal;
  const time = minutesText(t.unit === 'min' ? t.goal : t.least);
  switch (t.area) {
    case 'mic':
      return t.unit === 'day' ? `${n} gün, günde ${time} mikrofonda kal` : `${time} mikrofonda kal`;
    case 'cam':
      return `${time} odada kameranı aç`;
    case 'voice':
      return t.unit === 'call' ? `${n} sesli arama yap (en az ${time})` : `${time} sesli arama yap`;
    case 'video':
      return t.unit === 'call' ? `${n} görüntülü arama yap (en az ${time})` : `${time} görüntülü arama yap`;
    case 'match':
      return `Hemen Tanış’ta ${n} kişiyle konuş`;
    case 'msg':
      return `${n} kişiye cevap yaz`;
    case 'gift':
      return `${n} kişiden hediye al`;
    case 'moment':
      return t.unit === 'post' && n > 1 ? `${n} ayrı günde an paylaş` : 'Bir an paylaş';
  }
}

/** The count under the bar's right end: "12/15 dk", "3/5". */
export const progressText = (t: Pick<HostTask, 'unit' | 'goal' | 'done'>) => (t.unit === 'min' ? `${t.done}/${t.goal} dk` : `${t.done}/${t.goal}`);
