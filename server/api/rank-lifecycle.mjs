// Rütbe süresi bildirimleri (the owners' Rütbe şartnamesi §32; docs/RUTBE_MOTORU.md "Faz 6"): SimilarClub Sistem tells
// each person 7 days, 3 days and 24 hours before their Rütbe ends, once it ended, and when a purchase renewed or
// upgraded it. "Ends" is the end of their whole Rütbe: a higher tier bought over a lower one runs alongside it, so the
// Rütbe ends when the last of them does (economy.mjs statusOf chains each tier's terms). Each notice is written once
// (its ref names the end it tells of, or the purchase), whatever the number of sweeps or servers; a renewal moves the
// end, so the new term is told again in its turn. A sweep that missed a step sends only the most pressing one, and a
// Rütbe that ended more than two days ago is never told. Category `rank` (it rings the phone; Canlı ayarlar
// "Sistem bildirimleri" switches it off). A higher tier ending while a lower one runs on is told too ("Dük süren
// bitti, Kont rütben sürüyor."). Nothing here moves money; an ended or lowered Rütbe has its room lock squared
// (vip-lapse.mjs squareVip: the password goes when no source gives the right any more).
import { db, env } from './core.mjs';
import { statusOf } from './economy.mjs';
import { systemNotice } from './system-notices.mjs';
import { tierName } from './rank-privileges.mjs';
import { squareVip } from './vip-lapse.mjs';

const DAY = 86_400_000;
/** Where the notice leads: the Rütbe page. */
const LINK = '/vip?tab=noble';
const dayText = (t) => new Date(t).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric' });
const RENEW = 'Ayrıcalıklarını kullanmaya devam etmek için rütbeni yenileyebilirsin.';
/** The steps before the end, the most pressing first. */
const STEPS = [
  { kind: 'h24', within: DAY, body: (name) => `${name} rütbenin sona ermesine 24 saatten az kaldı. ${RENEW}` },
  { kind: 'd3', within: 3 * DAY, body: (name) => `${name} rütbenin sona ermesine 3 gün kaldı. ${RENEW}` },
  { kind: 'd7', within: 7 * DAY, body: (name) => `${name} rütbenin sona ermesine 7 gün kaldı. ${RENEW}` },
];

/** When someone's whole Rütbe ends and the tier that ends last, from their status now; null without one. */
function rankEndOf(st) {
  let last = null;
  for (const x of st.items.values()) if (x.kind === 'noble' && x.until !== null && (!last || x.until > last.until)) last = x;
  return last;
}

/** One pass: the notices due now. Answers how many were written (tests; the log). */
export async function sweepRankNotices() {
  let sent = 0;
  // Whose running Rütbe term ends within the week (their whole Rütbe may still run longer: statusOf says).
  const soon = await db.query(
    `SELECT DISTINCT user_id FROM entitlements
      WHERE kind = 'noble' AND revoked_at IS NULL AND starts_at <= now() AND ends_at > now() AND ends_at <= now() + interval '7 days'
      LIMIT 5000`,
  );
  for (const { user_id: uid } of soon.rows) {
    const st = await statusOf(db, uid);
    const end = rankEndOf(st);
    if (!end) continue;
    const step = STEPS.find((s) => end.until - st.now <= s.within);
    if (!step) continue;
    const at = new Date(end.until).toISOString();
    const ok = await systemNotice({
      target: uid,
      category: 'rank',
      ref: `rank:${step.kind}:${at}`,
      title: 'Rütbenin süresi bitiyor',
      body: `${step.body(tierName(end.tier))} Bitiş: ${dayText(end.until)}.`,
      data: { kind: step.kind, tier: end.tier, endsAt: at },
      link: LINK,
    });
    if (ok) sent++;
  }
  const squared = new Set();
  // Whose Rütbe ended in the last two days (none of their terms runs now).
  const ended = await db.query(
    `SELECT DISTINCT ON (user_id) user_id, tier, ends_at FROM entitlements
      WHERE kind = 'noble' AND revoked_at IS NULL AND user_id IN (
        SELECT user_id FROM entitlements WHERE kind = 'noble' AND revoked_at IS NULL
         GROUP BY user_id HAVING max(ends_at) <= now() AND max(ends_at) > now() - interval '2 days')
      ORDER BY user_id, ends_at DESC, tier DESC
      LIMIT 5000`,
  );
  for (const x of ended.rows) {
    const at = x.ends_at.toISOString();
    const ok = await systemNotice({
      target: x.user_id,
      category: 'rank',
      ref: `rank:ended:${at}`,
      title: 'Rütbenin süresi bitti',
      body: `${tierName(x.tier)} rütbenin süresi bitti; rütbe ayrıcalıkların kapandı. Görünüş tercihlerin ve kalıcı eşyaların duruyor, rütbeni yenilediğinde geri gelir. Rütbeyle açtığın gizlilik ayarları varsayılana döner; yenileyince yeniden açman gerekir. Odanı başka bir hakla kilitleyemiyorsan şifresi kaldırılır.`,
      data: { kind: 'ended', tier: x.tier, endedAt: at },
      link: LINK,
    });
    if (ok) {
      sent++;
      squared.add(x.user_id);
    }
  }
  // A higher tier's term ended in the last two days while a lower one runs on: told once ("Dük süren bitti, Kont
  // rütben sürüyor."). A renewal of the same tier runs on, so it isn't told.
  const down = await db.query(
    `SELECT e.user_id, e.tier, e.ends_at, r.now_tier FROM entitlements e
       CROSS JOIN LATERAL (SELECT max(x.tier) AS now_tier FROM entitlements x
                            WHERE x.user_id = e.user_id AND x.kind = 'noble' AND x.revoked_at IS NULL AND x.starts_at <= now() AND x.ends_at > now()) r
      WHERE e.kind = 'noble' AND e.revoked_at IS NULL AND e.ends_at <= now() AND e.ends_at > now() - interval '2 days' AND r.now_tier < e.tier
      LIMIT 5000`,
  );
  for (const x of down.rows) {
    const at = x.ends_at.toISOString();
    const ok = await systemNotice({
      target: x.user_id,
      category: 'rank',
      ref: `rank:down:${x.tier}:${at}`,
      title: 'Rütben değişti',
      body: `${tierName(x.tier)} süren bitti, ${tierName(x.now_tier)} rütben sürüyor.`,
      data: { kind: 'down', tier: x.tier, now: x.now_tier, endedAt: at },
      link: LINK,
    });
    if (ok) {
      sent++;
      squared.add(x.user_id);
    }
  }
  // Their rights changed: a room locked only by the Rütbe right opens now (vip-lapse.mjs; its sweep would too).
  for (const id of squared) await squareVip(id).catch((e) => console.error('rank square', String(e?.message ?? e).slice(0, 200)));
  return sent;
}

/**
 * After a Rütbe purchase committed (economy.mjs POST /api/shop/buy, `ref` the buy's): "renewed" when it extended a
 * running term of the same tier, "upgraded" when it started over a lower one. A first Rütbe has its own screen.
 */
export async function noteRankBuy(uid, ref) {
  try {
    const e = (await db.query("SELECT id, sku, tier, starts_at, ends_at FROM entitlements WHERE user_id = $1 AND ref = $2 AND kind = 'noble' AND revoked_at IS NULL", [uid, ref])).rows[0];
    if (!e) return;
    const before = (
      await db.query(
        `SELECT bool_or(sku = $3 AND ends_at >= $4) AS renewed, max(tier) FILTER (WHERE tier < $5 AND ends_at > $4) AS lower
           FROM entitlements WHERE user_id = $1 AND kind = 'noble' AND revoked_at IS NULL AND id <> $2 AND starts_at < $4 + interval '1 second'`,
        [uid, e.id, e.sku, e.starts_at, e.tier],
      )
    ).rows[0];
    const st = await statusOf(db, uid);
    const until = st.items.get(e.sku)?.until ?? e.ends_at.getTime();
    const days = Math.round((e.ends_at.getTime() - e.starts_at.getTime()) / DAY);
    const name = tierName(e.tier);
    if (before.renewed) {
      await systemNotice({
        target: uid,
        category: 'rank',
        ref: `rank:renewed:${ref}`,
        title: 'Rütben yenilendi',
        body: `${name} rütben ${days} gün uzadı. Yeni bitiş: ${dayText(until)}.`,
        data: { kind: 'renewed', tier: e.tier, endsAt: new Date(until).toISOString() },
        link: LINK,
      });
    } else if (before.lower) {
      await systemNotice({
        target: uid,
        category: 'rank',
        ref: `rank:upgraded:${ref}`,
        title: 'Rütben yükseltildi',
        body: `Yeni rütben: ${name}! Yeni ayrıcalıkların açıldı; bitiş: ${dayText(until)}. ${tierName(before.lower)} rütbenin süresi aynı anda işlemeye devam ediyor.`,
        data: { kind: 'upgraded', tier: e.tier, from: Number(before.lower), endsAt: new Date(until).toISOString() },
        link: LINK,
      });
    }
  } catch (err) {
    console.error('rank buy notice', String(err?.message ?? err).slice(0, 200));
  }
}

let timer = null;
/** Every 10 minutes (RANK_NOTICE_SWEEP_MS for tests), the first a minute after the start. */
export function startRankNotices() {
  if (timer) return;
  const every = Number(env.RANK_NOTICE_SWEEP_MS) || 600_000;
  const run = () => sweepRankNotices().catch((e) => console.error('rank notices', String(e?.message ?? e).slice(0, 200)));
  const schedule = (ms) => {
    timer = setTimeout(async () => {
      await run();
      if (timer) schedule(every);
    }, ms);
    timer.unref?.();
  };
  schedule(Math.min(every, 60_000));
}
export function stopRankNotices() {
  clearTimeout(timer);
  timer = null;
}
