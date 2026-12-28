// Direct messages, stored on the server so they survive reinstalls and reach the other phone.
//
//   POST /api/messages       { to, text, image?, event?, ref, price? } → { message, replay, price?, coins? }
//   GET  /api/messages?with=&before=                → { messages, peer? } (newest first, 50 per page)
//   GET  /api/conversations                         → { conversations }  (last message and unread count)
// Online status (Dec 2026): each conversation's `user` carries `online` and `lastSeenAt`, and the newest page of a
// thread carries `peer: { online, lastSeenAt }` for the chat's header, as far as that person (and I) show it and
// never across a block (privacy.mjs presenceOf, one query for the list). Older apps ignore both.
//   POST /api/messages/read  { with }               → { read }
// Messages to or from someone either side has blocked are refused, and so are messages the recipient's "Bana
// kimler mesaj gönderebilir?" doesn't allow (privacy.mjs dmRefusal: 403, code privacy). A new message rings the
// recipient's phone (push.mjs); an open app polls. At most 30 messages a minute per person, against spam. A message that
// shares a phone number, IBAN, e-mail, link or social media account is refused (contact-filter.mjs).
// A message from someone who isn't a streamer to a streamer they don't follow each other with costs dm_price
// coins (one-on-one.mjs pairOf), taken with the message; the answer then carries the sender's coins. The coins wait
// for the streamer's answer (message-holds.mjs): answered within reply_minutes they become her diamonds, otherwise
// they go back to the sender. An answer of hers settles them at once (the answer carries `reward`). A newer app sends
// the price its chat showed (`price`, Dec 2026): another price now is a 409 price_changed (with `price`) and nothing
// is stored or taken; an older app sends none and pays the price now.
// A quick reply ({ quick: n }, a woman streamer, auto-chat.mjs) takes its words from the pool and one of her daily
// rights; the answer carries `quick` (what is left). Automatic messages are sent by the server itself (auto-chat.mjs).
// A photo (image: a photo this person put in the storage for a chat, media.mjs dm/<their id>/…) goes with a
// streamer from the heart level, otherwise between people who follow each other (pairOf photo); its text is
// optional.
// An event sent to a friend (event: an approved Etkinlik Merkezi event, events.mjs) carries the event: new apps draw
// it as the event's card ({ event: { id, title, startsAt } }), older ones only show the text, which says it in words.
// A gift sent from the chat (gifts.mjs, place chat) is a line the server writes with the gift: it carries
// { gift: { id, count } } (GIFT_LINE), from which new apps draw the gift's card and play its animation once; older ones
// show its text. Only the server can write such a line, so a typed "Hediye gönderdi: …" (the look of one, a scam
// lure) is refused (fakeGiftLine).
//
// Owners, 27 Nov 2026 (migration 139):
//   - Yanıtla: { replyTo: <a message of this chat> } quotes it; every message carries replyTo { id, from, text, photo }
//     (older apps show the text alone).
//   POST /api/messages/unsend { id } → { message }   The writer takes a message back within UNSEND_SECONDS (2 min). It
//     stays stored for moderation and reads "Bu mesaj geri alındı" (retracted: 'unsent', no photo) for everyone. One
//     that carries money (a paid message, an answer that earned its diamonds, an opened paid photo, a gift) stays.
//   - Ücretli fotoğraf: { image, paid: true } from an approved streamer to someone who pays her (pairOf earner): the
//     recipient sees a locked card (paidPhoto { price, state, until }; no photo, older apps a line of text), and
//   POST /api/messages/open { id, price } → { message, coins }   pays dm_photo_price coins (her diamonds, as a paid
//     message's) and shows it. Not opened within PAID_PHOTO_SECONDS (2 min) it is gone (retracted: 'expired').
//
// Sesli mesaj (owners, 17 Dec 2026): { voice: a recording this person put in the storage for a chat (media.mjs kind
// 'dmvoice', dmvoice/<their id>/….m4a) }. The server reads the file back and keeps it only if it is an MP4 sound file
// of 1 s to dm_voice_seconds (voice-intro.mjs voiceCheck, its length from the file itself); the message carries
// voice { url, ms } and the text VOICE_TEXT. It is a message like a typed one: the same block, "Bana kimler mesaj
// gönderebilir?", mute, message price and hold, Geri al and report (the report's copy keeps the recording for staff).
// dm_voice_on 0 refuses new ones (403, code voice_off); those sent stay. Older apps read OLD_APP_VOICE_TEXT.
// Its words are read by the contact filter as a typed message's are (dm-voice-scan.mjs, owners 18 Dec 2026): a
// recording that shares a number or an account is refused (400 contact_blocked, field 'voice', place 'dm.voice'); one
// the speech-to-text service could not read in time goes through and is scanned later (voice_scan_due).
import { HttpError, PLAN_PER_CALL, REF, auth, blockedBetween, contactError, countRefusal, db, env, int, limit, publicText, readJson, rivalNamed, tx, userId } from './core.mjs';
import { noteAutoReply, quickAfter, quickReplyOf, takeQuota } from './auto-chat.mjs';
import { live } from './live-settings.mjs';
import { answerHolds, holdColumns, holdMessage, holdView, replySeconds } from './message-holds.mjs';
import { systemNotice } from './system-notices.mjs';
import { bondTalk } from './bonds.mjs';
import { messageXp } from './relationship-xp.mjs';
import { checkRival, checkSequence, getRules, isNumberOnly } from './contact-filter.mjs';
import { DUP_LIMIT, DUP_MESSAGE, QUALITY_MESSAGE, checkQuality, dupKey } from './message-quality.mjs';
import { keyOf, readStored, removeFiles, storageOn, verifyUpload } from './media.mjs';
import { voiceCheck } from './voice-intro.mjs';
import { adInviteAlert } from './ad-reports.mjs';
import { mayShareNumber } from './dm-right.mjs';
import { scanVoice, voiceRefusal, voiceScanOn } from './dm-voice-scan.mjs';
import { pairOf, payOneOnOne, wantsMessagePush } from './one-on-one.mjs';
import { dmRefusal, presenceOf } from './privacy.mjs';
import { line, lineMessage } from './live-line.mjs';
import { notify } from './push.mjs';
import { assertMay } from './sanctions.mjs';
import { assertRankEmojiText } from './rank-emoji.mjs';
import { lockSendAccounts } from './send-locks.mjs';
import { womanOk } from './woman-rule.mjs';

const PAGE = 50;
/** Sabitlenen sohbet sınırı and how many chats one delete takes (Mesajlar, 13 Dec 2026). */
const PIN_MAX = 5;
const DELETE_MAX = 200;
/** GET /api/conversations first looks for the 200 latest talks among this many of my newest lines. */
const TALK_WINDOW = 3000;
/**
 * Both people's rows, in id order, before a message names them. The message's keys are checked against both rows
 * (sender first): without this a message could hold one person's row and wait for the other's while a gift, a bond or
 * a refund that locks both in id order waits the other way round (test/money-fuzz.test.mjs found it). Not FOR KEY SHARE,
 * which Postgres can lose under a concurrent update (send-locks.mjs).
 */
const lockPair = (c, a, b) => lockSendAccounts(c, [a, b]);
export const UNSEND_SECONDS = 120;
export const PAID_PHOTO_SECONDS = 120;
export const UNSENT_TEXT = 'Bu mesaj geri alındı';
export const EXPIRED_TEXT = 'Ücretli fotoğraf açılmadı, süresi doldu';
/** A voice message's stored text (the conversation list, a quoted voice message), and what older apps show instead. */
export const VOICE_TEXT = '🎤 Sesli mesaj';
export const OLD_APP_VOICE_TEXT = '🎤 Sesli mesaj — dinlemek için uygulamayı güncelle';
/** The largest voice file read back (media.mjs dmvoice). */
const VOICE_BYTES = 3 * 1024 * 1024;
const snippet = (t, n) => {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};
/** What a message is now: taken back, a paid photo gone unopened, still locked (for `me`, not its writer), or open. */
function stateOf(m, me) {
  const paid = m.paid_price !== null && m.paid_price !== undefined;
  const expired = paid && !m.paid_opened_at && new Date(m.paid_until).getTime() <= Date.now();
  const gone = m.retracted_at ? 'unsent' : expired ? 'expired' : null;
  return { paid, gone, locked: paid && !gone && !m.paid_opened_at && me !== m.sender };
}
/** The message a reply quotes (columns rp_* of withEvent), as the bubble shows it over the reply. */
const replyOf = (m) =>
  m.reply_to && m.rp_sender
    ? {
        replyTo: {
          id: Number(m.reply_to),
          from: m.rp_sender,
          text: m.rp_retracted ? UNSENT_TEXT : m.rp_paid ? 'Ücretli fotoğraf' : snippet(m.rp_body, 120),
          photo: !!m.rp_image && !m.rp_retracted && !m.rp_paid,
        },
      }
    : {};
export const out = (m, me = null) => {
  const { paid, gone, locked } = stateOf(m, me);
  const price = Number(m.paid_price);
  return {
  id: Number(m.id),
  from: m.sender,
  to: m.recipient,
  // Older apps show only this: a taken-back message, a locked or expired paid photo in words.
  text: gone === 'unsent' ? UNSENT_TEXT : gone === 'expired' ? EXPIRED_TEXT : locked ? `🔒 Ücretli fotoğraf (${price} jeton). Açmak için uygulamayı güncelle.` : m.voice_url ? OLD_APP_VOICE_TEXT : m.body,
  image: gone || locked ? null : (m.image_url ?? null),
  // Only on a voice message still shown (Sesli mesaj): its recording and length; newer apps play it.
  ...(m.voice_url && !gone ? { voice: { url: m.voice_url, ms: Number(m.voice_ms) || 0 } } : {}),
  createdAt: m.created_at,
  readAt: m.read_at,
  ...(gone ? { retracted: gone } : {}),
  ...(paid ? { paidPhoto: { price, state: gone ? 'expired' : m.paid_opened_at ? 'open' : 'locked', until: new Date(m.paid_until).toISOString() } } : {}),
  ...(gone ? {} : replyOf(m)),
  // Only on an event's message, so the others read as before.
  ...(m.event_id && !gone ? { event: { id: Number(m.event_id), title: m.event_title ?? null, startsAt: m.event_starts_at ?? null } } : {}),
  // Only on a gift's line (GIFT_LINE): the gift and how many.
  ...(m.gift_id ? { gift: { id: m.gift_id, count: Number(m.gift_count) } } : {}),
  // Only on a Coins Bank's card (coins-bank-pay.mjs): its WhatsApp number or an IBAN as sent; older apps show the text.
  ...(m.card && !gone ? { card: m.card } : {}),
  // Only on an automatic message or a quick reply (auto-chat.mjs): new apps label it, older ones show the text.
  ...(m.source && m.source !== 'manual' ? { source: m.source } : {}),
  // A paid message waiting for its answer (message-holds.mjs): its reward to the streamer, its fee to the payer.
  ...(me ? holdView(m, me) : {}),
  };
};
/**
 * The gift a message is the line of (gifts.mjs writes it in the gift's own transaction, ref `gift:<the gift's ref>`;
 * `gift-` before Nov 2026): the same sender, that ref and the same moment. A phone's ref can't hold ':' (core.mjs REF),
 * and a message a phone took a `gift-` ref for beforehand was written earlier than the gift, so it never matches.
 */
const GIFT_LINE = (m) =>
  `LEFT JOIN gift_events ge ON ge.sender = ${m}.sender AND left(${m}.ref, 5) IN ('gift:', 'gift-') AND ge.ref = substr(${m}.ref, 6) AND ge.created_at = ${m}.created_at`;
/** A message row with its event's title and start, its gift (GIFT_LINE), and its hold (out). */
const REPLY_COLUMNS = 'rp.sender AS rp_sender, rp.body AS rp_body, rp.image_url AS rp_image, rp.retracted_at IS NOT NULL AS rp_retracted, rp.paid_price IS NOT NULL AS rp_paid';
const withEvent = () => `SELECT m.*, e.title AS event_title, e.starts_at AS event_starts_at, ge.gift_id, ge.count AS gift_count, ${holdColumns()}, ${REPLY_COLUMNS}
  FROM messages m LEFT JOIN events e ON e.id = m.event_id ${GIFT_LINE('m')} LEFT JOIN message_holds hd ON hd.message_id = m.id LEFT JOIN messages rp ON rp.id = m.reply_to`;
/**
 * Text that looks like a gift's line ("Hediye gönderdi: Aslan"): only the server writes those, with the gift. Read
 * past case, spaces, invisible characters and leading symbols, so "🎁 HEDİYE  gönderdi :" is the same.
 */
export function fakeGiftLine(text) {
  const t = String(text ?? '').normalize('NFKC').replace(/[\p{Cf}]/gu, '').toLocaleLowerCase('tr-TR');
  return /^[^\p{L}\p{N}]*hed[iı]ye\s*g[öo]nderd[iı]\s*[:：\-–—→>]/u.test(t);
}
export const FAKE_GIFT_LINE = 'Hediye satırını yalnızca gerçek bir hediye yazar. Hediye göndermek için sohbetteki hediye düğmesini kullan.';
/** The text a photo without words carries (the conversation list and the notification show it). */
export const PHOTO_TEXT = 'Fotoğraf';

/** The approved event a message shares (its id, title and start), or null for none; a 400 for any other. */
async function eventOf(v) {
  if (v === undefined || v === null) return null;
  if (!Number.isSafeInteger(v) || v < 1) throw new HttpError(400, 'Geçersiz etkinlik');
  const r = await db.query("SELECT id, title, starts_at FROM events WHERE id = $1 AND status = 'approved'", [v]);
  if (!r.rowCount) throw new HttpError(400, 'Bu etkinlik paylaşılamaz');
  return r.rows[0];
}

/** Only a photo this person put in the storage for a chat (media.mjs: dm/<their id>/...), or null for none. */
function photoOf(v, me) {
  if (v === undefined || v === null || v === '') return null;
  const base = (env.S3_PUBLIC_URL ?? '').replace(/\/$/, '');
  const mine = `${base}/dm/${me.id}/`;
  if (!base || typeof v !== 'string' || v.length > 500 || !v.startsWith(mine) || !/^[A-Za-z0-9._-]+$/.test(v.slice(mine.length)))
    throw new HttpError(400, 'Geçersiz fotoğraf');
  return v;
}

/**
 * A chat photo its writer took back (Geri al): its file (GET /api/media/f/dm/…, index.mjs) is no longer sent, so a
 * phone that still shows the message (an older app, a chat list that never read the chat again) can't open it. The
 * file stays in the storage for moderation; one a report holds a copy of (report_messages, report_chats) is still sent, as the
 * staff's evidence. A file no message took back, or one another message still shows, goes out as before.
 */
export async function photoTakenBack(key) {
  const base = (env.S3_PUBLIC_URL ?? '').replace(/\/$/, '');
  if (!base || typeof key !== 'string') return false;
  // A chat photo (image_url) or a voice message's recording (voice_url, Sesli mesaj): the same rule.
  const col = key.startsWith('dm/') ? 'image_url' : key.startsWith('dmvoice/') ? 'voice_url' : null;
  if (!col) return false;
  const url = `${base}/${key}`;
  const r = await db.query(`SELECT bool_or(retracted_at IS NOT NULL) AS back, bool_or(retracted_at IS NULL) AS shown FROM messages WHERE ${col} = $1`, [url]);
  if (!r.rows[0]?.back || r.rows[0].shown) return false;
  return !(await db.query(`SELECT 1 FROM report_messages WHERE ${col} = $1 UNION ALL SELECT 1 FROM report_chats WHERE ${col} = $1 LIMIT 1`, [url])).rowCount;
}

/** Only a recording this person put in the storage for a chat (media.mjs: dmvoice/<their id>/….m4a), or null for none. */
function voiceOf(v, me) {
  if (v === undefined || v === null || v === '') return null;
  const base = (env.S3_PUBLIC_URL ?? '').replace(/\/$/, '');
  const mine = `${base}/dmvoice/${me.id}/`;
  if (!base || typeof v !== 'string' || v.length > 500 || !v.startsWith(mine) || !/^[A-Za-z0-9._-]+\.m4a$/.test(v.slice(mine.length)))
    throw new HttpError(400, 'Geçersiz ses kaydı');
  return v;
}

/**
 * A number typed a few digits at a time ("0532", "123", "45", "67"): a number-only message is read together
 * with the sender's number-only messages to the same person just before it, within a few minutes.
 */
async function assertNoSplitNumber(me, to, body, ref) {
  if (!isNumberOnly(body)) return;
  const { windowSeconds, maxMessages } = getRules().sequence;
  const r = await db.query(
    `${PLAN_PER_CALL} SELECT body FROM messages
      WHERE sender = $1 AND recipient = $2 AND ref <> $3 AND created_at > now() - make_interval(secs => $4)
      ORDER BY id DESC LIMIT $5`,
    [me.id, to, ref, windowSeconds, maxMessages - 1],
  );
  const verdict = checkSequence(r.rows.map((m) => m.body).reverse(), body);
  if (verdict.ok) return;
  const said = [...r.rows.map((m) => m.body).reverse(), body].join('\n');
  throw contactError(verdict.category, 'text', await countRefusal(me.id, verdict.category, 'dm.sequence', { text: said, to }));
}

/**
 * Another app's name sent on its own after talk of another app ("Uygulama" … "Zili"; contact-filter.mjs checkRival):
 * read with the last lines of the talk, both sides' (the answer to "hangi uygulama?" is the same ad). The lines are
 * read only for a short message that holds such a name.
 */
const RIVAL_WINDOW_SECONDS = 600;
const RIVAL_LINES = 12;
async function assertNoRivalName(me, to, body, ref) {
  if (checkRival(null, body).ok) return;
  const r = await db.query(
    `${PLAN_PER_CALL} SELECT body, sender = $1 AS mine FROM messages
      WHERE LEAST(sender, recipient) = LEAST($1::uuid, $2::uuid) AND GREATEST(sender, recipient) = GREATEST($1::uuid, $2::uuid)
        AND NOT (sender = $1 AND ref = $3) AND source IN ('manual', 'quick_reply') AND created_at > now() - make_interval(secs => $4)
      ORDER BY id DESC LIMIT $5`,
    [me.id, to, ref, RIVAL_WINDOW_SECONDS, RIVAL_LINES],
  );
  const before = r.rows.reverse();
  const verdict = checkRival(before.map((m) => m.body), body);
  if (verdict.ok) return;
  // Only the sender's own lines are kept with the refusal.
  const said = [...before.filter((m) => m.mine).map((m) => m.body), body].slice(-6).join('\n');
  throw contactError(verdict.category, 'text', await countRefusal(me.id, verdict.category, 'dm.rival', { text: said, to }));
}

/**
 * The talks under someone's window (talksOf), kept for those whose newest TALK_WINDOW lines hold fewer than 200 people
 * (a streamer and her regulars, a couple): their whole history was summed on every call, and the app calls on each new
 * message (perf audit, Dec 2026: 50-180 ms a call with 120k lines). Kept with `below`, the oldest line of the window
 * they were read with; a later call reads only the lines that have left the window since. Lines that far down are
 * settled: a line's id is taken as it is written, and its transaction lasts moments, not the time thousands of newer
 * lines of the same person take. A talk whose line is gone (an erased account, social.mjs) has the history read again
 * (GET /api/conversations). Each is read whole again after TALKS_CACHE_MS (default 10 min; 0: on every call), for at
 * most OLDER_TALKS_MAX people.
 */
const OLDER_TALKS_MS = Math.max(0, Number(env.TALKS_CACHE_MS ?? 600_000) || 0);
const OLDER_TALKS_MAX = 500;
const olderTalks = new Map();
/** My 200 latest talks among my lines in `range` ($2, $3): the newest line with each person. */
const talksIn = (range) => `SELECT peer, max(id) AS id FROM (
     SELECT recipient AS peer, id FROM messages WHERE sender = $1 AND source <> 'follow' AND ${range}
     UNION ALL
     SELECT sender AS peer, id FROM messages WHERE recipient = $1 AND ${range}) t
   GROUP BY peer ORDER BY max(id) DESC LIMIT 200`;
// Two texts, so the whole history and the few lines that left the window each keep a plan of their own.
const TALKS_UNDER = talksIn('id < $2');
const TALKS_BETWEEN = talksIn('id >= $2 AND id < $3');
/** The 200 latest of `talks` ({ peer, id }), one per person: their newest line. */
function latest(talks) {
  const top = new Map();
  for (const x of talks) if (!(top.get(x.peer) >= Number(x.id))) top.set(x.peer, Number(x.id));
  return [...top].map(([peer, id]) => ({ peer, id })).sort((a, b) => b.id - a.id).slice(0, 200);
}
/** My 200 latest talks ({ peer, id }: the newest line with each person), newest first. */
async function talksOf(uid) {
  // The newest message with each person (from the sender and recipient indexes), the 200 latest talks. First among
  // my newest TALK_WINDOW lines: with 200 people in them (or every line of mine), nobody outside has a newer one, so
  // a long history isn't summed on every call (the app reads this on each sync; perf audit, Dec 2026).
  const w = (
    await db.query(
      `${PLAN_PER_CALL} WITH w AS (SELECT peer, id FROM (
                    (SELECT recipient AS peer, id FROM messages WHERE sender = $1 AND source <> 'follow' ORDER BY id DESC LIMIT ${TALK_WINDOW})
                    UNION ALL
                    (SELECT sender AS peer, id FROM messages WHERE recipient = $1 ORDER BY id DESC LIMIT ${TALK_WINDOW})) t
                  ORDER BY id DESC LIMIT ${TALK_WINDOW})
       SELECT peer, max(id) AS id, (SELECT count(*) FROM w) AS lines, (SELECT min(id) FROM w) AS oldest FROM w GROUP BY peer ORDER BY max(id) DESC LIMIT 200`,
      [uid],
    )
  ).rows;
  if (w.length >= 200 || Number(w[0]?.lines ?? 0) < TALK_WINDOW) return latest(w);
  // Otherwise the talks under the window as well (olderTalks): the kept ones with the lines that left the window since,
  // or the whole history under it.
  const below = Number(w[0].oldest);
  const now = Date.now();
  let kept = olderTalks.get(uid);
  if (kept && now - kept.at >= OLDER_TALKS_MS) kept = undefined;
  if (!kept || kept.below < below) {
    const add = kept ? await db.query(TALKS_BETWEEN, [uid, kept.below, below]) : await db.query(TALKS_UNDER, [uid, below]);
    kept = { at: kept?.at ?? now, below, talks: latest([...(kept?.talks ?? []), ...add.rows]) };
  }
  olderTalks.delete(uid);
  if (OLDER_TALKS_MS) olderTalks.set(uid, kept);
  // The longest unused go first, so the map never grows past OLDER_TALKS_MAX.
  while (olderTalks.size > OLDER_TALKS_MAX) olderTalks.delete(olderTalks.keys().next().value);
  return latest([...kept.talks, ...w]);
}

/** The Selam button's message (app components/use-greet.ts GREETING). */
const GREETING = 'Selam! 👋';

/** A paid message whose price moved since the screen showed it: nothing is stored or taken. */
const priceChanged = (price) =>
  Object.assign(new HttpError(409, `Mesaj ücreti değişti: artık mesaj başı ${price.toLocaleString('tr-TR')} jeton. Yeni ücreti görüp yeniden gönder.`), {
    extra: { code: 'price_changed', price },
  });

/**
 * A card message the server writes for its sender (a Coins Bank's WhatsApp number or IBAN, coins-bank-pay.mjs): `body`
 * is the card in words for older apps. The same refusals as a typed message (mute, speed, block, the recipient's
 * "Bana kimler mesaj gönderebilir?"); no price, as the words are the server's, not typed. A retry of `ref` is answered
 * with the stored one (replay), never a second copy.
 */
export async function sendCard(me, to, body, card, ref) {
  await assertMay(me, 'dm');
  limit(`msg:${me.id}`, 30, 'Çok hızlı mesaj gönderiyorsun, biraz bekle');
  if (to === me.id) throw new HttpError(400, 'Kendine mesaj gönderemezsin');
  if (!REF.test(ref ?? '')) throw new HttpError(400, 'Geçersiz istek kimliği');
  const replay = async () => {
    const r = (await db.query(`${withEvent()} WHERE m.sender = $1 AND m.ref = $2`, [me.id, ref])).rows[0];
    return r ? { message: out(r, me.id), replay: true } : null;
  };
  const before = await replay();
  if (before) return before;
  const peer = await db.query('SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL', [to]);
  if (!peer.rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
  if (await blockedBetween(me.id, to)) throw new HttpError(403, 'Bu kişiye mesaj gönderemezsin');
  const refused = await dmRefusal(db, me.id, to);
  if (refused) throw Object.assign(new HttpError(403, refused), { extra: { code: 'privacy' } });
  const row = await tx(async (c) => {
    await lockPair(c, me.id, to);
    const r = await c.query(
      `INSERT INTO messages (sender, recipient, body, ref, source, card) VALUES ($1, $2, $3, $4, 'manual', $5)
       ON CONFLICT (sender, ref) DO NOTHING RETURNING *`,
      [me.id, to, body, ref, JSON.stringify(card)],
    );
    return r.rows[0] ?? null;
  });
  if (!row) return (await replay()) ?? { message: null, replay: true };
  wantsMessagePush(db, to, me.id)
    .then((yes) => (yes ? notify([to], { title: me.name, body: card.kind === 'whatsapp' ? '📱 WhatsApp numarasını gönderdi' : '🏦 Ödeme bilgilerini gönderdi', data: { type: 'message', from: me.id } }) : lineMessage([to], { from: me.id })))
    .catch((e) => console.error('card push', e.message));
  return { message: out((await db.query(`${withEvent()} WHERE m.id = $1`, [row.id])).rows[0] ?? row, me.id), replay: false };
}

export const messageRoutes = {
  async 'POST /api/messages'(req) {
    const me = await auth(req);
    // A mute that covers DMs (sanctions.mjs) stops them here, by the server's clock.
    await assertMay(me, 'dm');
    limit(`msg:${me.id}`, 30, 'Çok hızlı mesaj gönderiyorsun, biraz bekle');
    const b = await readJson(req);
    const to = userId(b.to, 'alıcı');
    if (to === me.id) throw new HttpError(400, 'Kendine mesaj gönderemezsin');
    if (!REF.test(b.ref ?? '')) throw new HttpError(400, 'Geçersiz istek kimliği');
    // The message price the chat showed (a newer app: its pair's dmPrice, 0 while not read yet). Another one when the
    // message would be paid is a 409 price_changed. An older app sends none and pays the price now, as before.
    const shown = b.price ?? null;
    if (shown !== null && !(Number.isSafeInteger(shown) && shown >= 0)) throw new HttpError(400, 'Geçersiz fiyat');
    // A quick reply: its words are the pool's, never the phone's (auto-chat.mjs).
    const quickNo = b.quick === undefined || b.quick === null ? null : int(b.quick, 1, 100);
    if (b.quick !== undefined && b.quick !== null && !quickNo) throw new HttpError(400, 'Geçersiz hazır cevap');
    const image = quickNo ? null : photoOf(b.image, me);
    if (image) await verifyUpload(image, 'dm');
    // Sesli mesaj: never with a photo, an event or a quick reply; read back and checked here (its length from the file).
    const voice = quickNo || image ? null : voiceOf(b.voice, me);
    if (image && b.voice !== undefined && b.voice !== null) throw new HttpError(400, 'Fotoğraf ve sesli mesaj ayrı gönderilir');
    let voiceMs = null;
    // Coins Bank accounts may share a phone number in private messages (owners, 11 Dec 2026): their buyers call them.
    // So may an account with Mesaj izni (dm-right.mjs).
    const sharesNumber = mayShareNumber(me);
    // Asking for a phone number is refused too, but not to or from one of those (contact-filter.mjs ASKS_PHONE).
    const noAsk = !sharesNumber && !mayShareNumber((await db.query('SELECT role, message_right_at FROM users WHERE id = $1', [to])).rows[0]);
    // A recording the speech-to-text service could not read as it was sent: scanned later (dm-voice-scan.mjs).
    let scanLater = false;
    let voiceFile = null;
    if (voice) {
      const sent = (await db.query('SELECT 1 FROM messages WHERE sender = $1 AND ref = $2', [me.id, b.ref])).rowCount > 0;
      // A retry of one already stored gets its replay below, even if the switch went off meanwhile.
      if (!sent && !live().dmVoiceOn) throw Object.assign(new HttpError(403, 'Sesli mesaj şu an kapalı'), { extra: { code: 'voice_off' } });
      if (!storageOn()) throw new HttpError(503, 'Sesli mesaj şu an gönderilemiyor');
      await verifyUpload(voice, 'dmvoice');
      const file = await readStored(keyOf(voice, me.id), VOICE_BYTES);
      const check = voiceCheck(file, live().dmVoiceSeconds * 1000);
      if (!check.ok) {
        if (!sent) removeFiles([voice], me.id);
        throw new HttpError(400, check.why);
      }
      voiceMs = check.ms;
      if (!sent) voiceFile = file;
    }
    const paidPhoto = b.paid === true;
    if (paidPhoto && !image) throw new HttpError(400, 'Ücretli gönderim yalnız fotoğrafla olur');
    const replyTo = b.replyTo === undefined || b.replyTo === null ? null : int(b.replyTo, 1, Number.MAX_SAFE_INTEGER);
    if (b.replyTo !== undefined && b.replyTo !== null && !replyTo) throw new HttpError(400, 'Geçersiz yanıt');
    const ev = image || quickNo || voice ? null : await eventOf(b.event);
    const body = quickNo
      ? await quickReplyOf(me, to, quickNo)
      : voice
        ? VOICE_TEXT
        : image && (b.text === undefined || b.text === null || String(b.text).trim() === '')
        ? PHOTO_TEXT
        : await publicText(b.text, 1, 1000, 'Mesaj', me, 'dm', 'text', { allowPhone: sharesNumber, noAsk, to });
    // The look of a gift's line, typed (a fake gift to lure someone): nothing is stored or charged.
    if (!quickNo && fakeGiftLine(body)) throw Object.assign(new HttpError(400, FAKE_GIFT_LINE), { extra: { code: 'fake_gift' } });
    // Spam (owners, 26 Nov 2026): one letter or digit, a run of one character; the same words a third time in a row.
    const typed = !quickNo && !voice && !(image && body === PHOTO_TEXT);
    if (typed && !checkQuality(body).ok) throw Object.assign(new HttpError(400, QUALITY_MESSAGE), { extra: { code: 'spam' } });
    if (typed) {
      const last = await db.query(`${PLAN_PER_CALL} SELECT body, ref FROM messages WHERE sender = $1 AND recipient = $2 ORDER BY id DESC LIMIT $3`, [me.id, to, DUP_LIMIT]);
      // A retry of a message already stored is not a repeat.
      if (last.rows.length === DUP_LIMIT && !last.rows.some((m) => m.ref === b.ref) && last.rows.every((m) => dupKey(m.body) === dupKey(body)))
        throw Object.assign(new HttpError(400, DUP_MESSAGE), { extra: { code: 'spam_repeat' } });
    }
    const source = quickNo ? 'quick_reply' : 'manual';
    const peer = await db.query('SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL', [to]);
    if (!peer.rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
    if (await blockedBetween(me.id, to)) throw new HttpError(403, 'Bu kişiye mesaj gönderemezsin');
    // Their "Bana kimler mesaj gönderebilir?" (privacy.mjs). A retry of a message already stored is answered below.
    const refused = await dmRefusal(db, me.id, to);
    if (refused && !(await db.query('SELECT 1 FROM messages WHERE sender = $1 AND ref = $2', [me.id, b.ref])).rowCount)
      throw Object.assign(new HttpError(403, refused), { extra: { code: 'privacy' } });
    // Rütbe Emojileri (rank-emoji.mjs): only a Rütbe that opens them sends one; a retry of a line already stored (the
    // Rütbe may have ended meanwhile) gets its replay below.
    if (!quickNo && !voice && !(await db.query('SELECT 1 FROM messages WHERE sender = $1 AND ref = $2', [me.id, b.ref])).rowCount) await assertRankEmojiText(db, me.id, body);
    if (typed && !sharesNumber) await assertNoSplitNumber(me, to, body, b.ref);
    if (typed) await assertNoRivalName(me, to, body, b.ref);
    if (replyTo) {
      const q = await db.query(
        `SELECT 1 FROM messages WHERE id = $1 AND retracted_at IS NULL AND source NOT IN ('follow', 'call')
            AND ((sender = $2 AND recipient = $3) OR (sender = $3 AND recipient = $2))`,
        [replyTo, me.id, to],
      );
      // The quoted message can be taken back after the answer went: a retry of an answer already stored (the app's
      // "tekrar dene" sends its quote again) gets its replay below, as with the privacy check above.
      if (!q.rowCount && !(await db.query('SELECT 1 FROM messages WHERE sender = $1 AND ref = $2', [me.id, b.ref])).rowCount)
        throw new HttpError(400, 'Yanıtladığın mesaj bulunamadı');
    }
    let paidPrice = null;
    if (paidPhoto) {
      // An approved streamer to someone who pays her (pairOf earner); the recipient chooses to pay, so no heart level.
      const pair = await pairOf(db, me.id, to);
      if (pair.earner !== me.id) throw new HttpError(403, 'Ücretli fotoğrafı yalnız onaylı yayıncılar, kendilerine ödeme yapan kişilere gönderebilir');
      paidPrice = live().dmPhotoPrice;
      if (!(paidPrice > 0)) throw new HttpError(403, 'Ücretli fotoğraf şu an kapalı');
    } else if (image) {
      const gate = (await pairOf(db, me.id, to)).photo;
      if (!gate.open) throw new HttpError(403, gate.why);
    }
    // A recording's words through the contact filter, once every other check has passed (a retry of one already
    // stored was scanned as it was sent). Waits at most the scan's timeout; a failure only scans it later.
    if (voiceFile && voiceScanOn()) {
      const s = await scanVoice(voiceFile, { allowPhone: sharesNumber, noAsk });
      if (s.state === 'hit') {
        removeFiles([voice], me.id);
        throw await voiceRefusal(me.id, s, 'dm.voice', to);
      }
      scanLater = s.state === 'failed';
    }
    const insert = (c) =>
      c.query(
        `INSERT INTO messages (sender, recipient, body, image_url, ref, event_id, source, template_no, reply_to, paid_price, paid_until, voice_url, voice_ms, voice_scan_due)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, CASE WHEN $10::int IS NULL THEN NULL ELSE now() + make_interval(secs => $11) END, $12, $13, CASE WHEN $14 THEN now() END)
         ON CONFLICT (sender, ref) DO NOTHING RETURNING *`,
        [me.id, to, body, image, b.ref, ev?.id ?? null, source, quickNo, replyTo, paidPrice, PAID_PHOTO_SECONDS, voice, voiceMs, scanLater],
      );
    const stored = async (id) => (await db.query(`${withEvent()} WHERE m.id = $1`, [id])).rows[0];
    const replay = async () => ({ message: out((await db.query(`${withEvent()} WHERE m.sender = $1 AND m.ref = $2`, [me.id, b.ref])).rows[0], me.id), replay: true });
    let row;
    let price = 0;
    let hold = null;
    let quickUsed = null;
    if ((await pairOf(db, me.id, to)).dmPrice > 0) {
      // A paid message: sent and paid together, or neither (a short balance is a 409, code insufficient). With the
      // reply rule on, the coins wait for the streamer's answer (message-holds.mjs).
      const prev = await db.query('SELECT 1 FROM messages WHERE sender = $1 AND ref = $2', [me.id, b.ref]);
      if (prev.rowCount) return replay();
      row = await tx(async (c) => {
        await c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[me.id, to]]);
        const pair = await pairOf(c, me.id, to);
        const r = await insert(c);
        if (!r.rowCount) return null;
        // After the ref is claimed: a retry of a message that went through gets its replay even if the price moved.
        if (shown !== null && pair.dmPrice > 0 && shown !== pair.dmPrice) throw priceChanged(pair.dmPrice);
        price = pair.dmPrice;
        const id = Number(r.rows[0].id);
        if (price > 0 && replySeconds() > 0) hold = await holdMessage(c, { message: r.rows[0], payer: me.id, earner: pair.earner, coins: price });
        else if (price > 0) await payOneOnOne(c, { kind: 'message', payer: me.id, earner: pair.earner, coins: price, ref: `msg:${id}`, label: 'Mesaj ücreti', income: `msg:${id}`, messageId: id });
        return r.rows[0];
      }).catch((e) => {
        if (e.code === '23505') return null;
        throw e;
      });
    } else if (quickNo) {
      // One of today's quick replies, taken with the message: a refusal or a replay takes none.
      row = await tx(async (c) => {
        await lockPair(c, me.id, to);
        const r = await insert(c);
        if (!r.rowCount) return null;
        quickUsed = await takeQuota(c, me.id, 'quick', live().quickDaily);
        if (quickUsed === null) throw Object.assign(new HttpError(409, (await quickAfter(me, live().quickDaily)).done), { extra: { code: 'quick_quota' } });
        return r.rows[0];
      }).catch((e) => {
        if (e.code === '23505') return null;
        throw e;
      });
    } else {
      // Selam (owners, 25 Nov 2026): a woman's greeting ("Selam! 👋", the Selam button's message, older apps' too)
      // takes one of the day's greet_daily_women rights with the message; past them nothing is stored.
      const greetMax = womanOk(me) && body === GREETING ? live().greetDaily : 0;
      row = await tx(async (c) => {
        await lockPair(c, me.id, to);
        const r = await insert(c);
        if (!r.rowCount) return null;
        if (greetMax > 0 && (await takeQuota(c, me.id, 'greet', greetMax)) === null)
          throw Object.assign(new HttpError(409, `Bugünlük selam hakkın bitti (günde ${greetMax}). Yarın yeniden selam verebilirsin.`), { extra: { code: 'greet_quota' } });
        return r.rows[0];
      }).catch((e) => {
        if (e.code === '23505') return null;
        throw e;
      });
    }
    if (!row) return replay();
    // Their notification preferences decide the push; the message itself has arrived either way, and never waits for
    // this. Without a push their newer phones still hear it on the live line (lineMessage).
    wantsMessagePush(db, to, me.id)
      .then((yes) =>
        yes
          ? notify([to], { title: me.name, body: paidPrice ? `🔒 Ücretli fotoğraf gönderdi (${paidPrice} jeton)` : image ? `${PHOTO_TEXT} gönderdi` : voice ? `${VOICE_TEXT} gönderdi` : body, data: { type: 'message', from: me.id } })
          : lineMessage([to], { from: me.id }),
      )
      .catch((e) => console.error('message push', e.message));
    // An invitation to another app: staff get a warning (ad-reports.mjs); never fails the message.
    if (typed) adInviteAlert(me, body, to).catch((e) => console.error('ad invite', e.message));
    // Another app's name that only the owners' list knows (rival-apps.mjs): the same, the message has gone.
    if (typed) rivalNamed({ sender: me.id, text: body, place: 'dm', to });
    // Talking back and forth raises a bond; never fails the message.
    bondTalk(me.id, to, Number(row.id)).catch((e) => console.error('bond talk', e.message));
    // Partners writing to each other count for their İlişki Deneyimi (relationship-xp.mjs); never fails the message.
    messageXp(me.id, to, source).catch((e) => console.error('relationship chat', e.message));
    // An answer to an automatic message counts for the matching; never fails the message.
    noteAutoReply(me.id, to).catch((e) => console.error('auto reply', e.message));
    // My answer settles the paid messages of theirs waiting for it (message-holds.mjs). A failure here is settled by
    // the sweep, which reads this message: it never loses the reward.
    const won = await answerHolds(row).catch((e) => {
      console.error('answer holds', e.message);
      return null;
    });
    if (won?.diamonds && live().messageNoticeMin > 0 && won.diamonds >= live().messageNoticeMin)
      void systemNotice({ target: me.id, category: 'message_reward', ref: `msgwin:${row.id}`, title: `💎 +${won.diamonds.toLocaleString('tr-TR')} elmas kazandın`, body: 'Gelen mesaja zamanında cevap verdin; kazancın hesabına aktarıldı.', data: { diamonds: won.diamonds, count: won.count, message: Number(row.id) }, link: '/gelir' });
    const view = out((await stored(row.id)) ?? row, me.id);
    const extra = {
      ...(won?.diamonds ? { reward: { diamonds: won.diamonds, count: won.count } } : {}),
      ...(hold ? { hold } : {}),
      ...(quickNo ? { quick: await quickAfter(me, quickUsed) } : {}),
    };
    if (!price) return { message: view, replay: false, ...extra };
    const coins = Number((await db.query('SELECT coins FROM users WHERE id = $1', [me.id])).rows[0].coins);
    return { message: view, replay: false, price, coins, ...extra };
  },

  async 'GET /api/messages'(req, url) {
    const me = await auth(req);
    const peer = userId(url.searchParams.get('with'));
    const before = Number(url.searchParams.get('before') ?? 0);
    const r = await db.query(
      `${withEvent()}
        WHERE LEAST(m.sender, m.recipient) = LEAST($1::uuid, $2::uuid) AND GREATEST(m.sender, m.recipient) = GREATEST($1::uuid, $2::uuid)
          AND ($3::bigint = 0 OR m.id < $3)
          -- A chat I deleted (dm_prefs.cleared_upto) shows only what came after.
          AND m.id > coalesce((SELECT cleared_upto FROM dm_prefs WHERE user_id = $1 AND peer = $2), 0)
          -- A follow's line (social.mjs) is the person followed's only.
          AND NOT (m.source = 'follow' AND m.sender = $1)
        ORDER BY m.id DESC LIMIT ${PAGE}`,
      [me.id, peer, Number.isSafeInteger(before) && before > 0 ? before : 0],
    );
    // The newest page (an open chat reads it every few seconds) also says whether they are online, for the header.
    const peerSeen = before > 0 ? null : (await presenceOf(db, me.id, [peer])).get(peer);
    // The server's clock: a reward's countdown runs against it, not the phone's.
    return { messages: r.rows.map((m) => out(m, me.id)), serverNow: new Date().toISOString(), ...(peerSeen && { peer: peerSeen }) };
  },

  async 'GET /api/conversations'(req) {
    const me = await auth(req);
    // My pins and deleted chats (dm_prefs): a deleted chat shows again only with a line newer than the delete.
    const prefs = new Map((await db.query('SELECT peer, pinned_at, cleared_upto FROM dm_prefs WHERE user_id = $1', [me.id])).rows.map((p) => [p.peer, p]));
    const cleared = (peer) => Number(prefs.get(peer)?.cleared_upto ?? 0);
    const shown = (l) => l.filter((x) => Number(x.id) > cleared(x.peer));
    const read = (l) =>
      db.query(
        `SELECT l.peer, m.*, u.name AS peer_name, u.avatar_url AS peer_avatar, ev.title AS event_title, ev.starts_at AS event_starts_at, ge.gift_id, ge.count AS gift_count,
                (SELECT count(*) FROM messages x WHERE x.recipient = $1 AND x.sender = l.peer AND x.read_at IS NULL AND x.id > l.cleared) AS unread
           FROM unnest($2::uuid[], $3::bigint[], $4::bigint[]) AS l(peer, id, cleared)
           JOIN messages m ON m.id = l.id
           JOIN users u ON u.id = l.peer
           LEFT JOIN events ev ON ev.id = m.event_id
           ${GIFT_LINE('m')}
          ORDER BY m.id DESC`,
        [me.id, l.map((x) => x.peer), l.map((x) => x.id), l.map((x) => cleared(x.peer))],
      );
    const l = shown(await talksOf(me.id));
    let r = await read(l);
    // A talk's line is gone (an erased account): the talks kept under my window may lack the next one, so read again.
    if (r.rows.length < l.length && olderTalks.delete(me.id)) r = await read(shown(await talksOf(me.id)));
    // Whether each is online now: one query for the page (privacy.mjs presenceOf), never one per row.
    const seen = await presenceOf(db, me.id, r.rows.map((x) => x.peer));
    const conversations = r.rows
      .map((x) => ({
        user: { id: x.peer, name: x.peer_name, avatarUrl: x.peer_avatar, ...(seen.get(x.peer) ?? { online: false, lastSeenAt: null }) },
        last: out(x, me.id),
        unread: Number(x.unread),
        ...(prefs.get(x.peer)?.pinned_at && { pinnedAt: prefs.get(x.peer).pinned_at.toISOString() }),
      }))
      // Pinned first (the newest pin on top), then by the newest line.
      .sort((a, b) => (b.pinnedAt ?? '').localeCompare(a.pinnedAt ?? '') || b.last.id - a.last.id);
    // Chats I deleted (on any phone): the app drops its own copy of their lines up to there.
    const deletedUpTo = Object.fromEntries([...prefs].filter(([, p]) => Number(p.cleared_upto) > 0).map(([peer, p]) => [peer, Number(p.cleared_upto)]));
    return { conversations, pinMax: PIN_MAX, deletedUpTo };
  },

  /** Sohbeti sabitle / sabitlemeyi kaldır: { with, pin } → { pinned }. At most PIN_MAX chats are pinned. */
  async 'POST /api/conversations/pin'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const peer = userId(b.with);
    if (peer === me.id) throw new HttpError(400, 'Geçersiz sohbet');
    if (b.pin !== true && b.pin !== false) throw new HttpError(400, 'Geçersiz istek');
    limit(`dm-pin:${me.id}`, 30, 'Çok hızlı değiştiriyorsun, biraz bekle');
    return tx(async (c) => {
      // One at a time per person, so two pins at once can't pass the limit together.
      await c.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [me.id]);
      if (b.pin) {
        const n = Number((await c.query('SELECT count(*) FROM dm_prefs WHERE user_id = $1 AND pinned_at IS NOT NULL AND peer <> $2', [me.id, peer])).rows[0].count);
        if (n >= PIN_MAX) throw Object.assign(new HttpError(409, `En çok ${PIN_MAX} sohbet sabitlenebilir. Önce birinin sabitlemesini kaldır.`), { extra: { code: 'pin_max', max: PIN_MAX } });
        const peerOk = (await c.query('SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL', [peer])).rowCount;
        if (!peerOk) throw new HttpError(404, 'Kişi bulunamadı');
      }
      await c.query(
        `INSERT INTO dm_prefs (user_id, peer, pinned_at) VALUES ($1, $2, CASE WHEN $3 THEN now() END)
         ON CONFLICT (user_id, peer) DO UPDATE SET pinned_at = CASE WHEN $3 THEN coalesce(dm_prefs.pinned_at, now()) END`,
        [me.id, peer, b.pin],
      );
      return { pinned: b.pin };
    });
  },

  /**
   * Sohbetleri sil (only from my list): { with: [ids] } (1–DELETE_MAX). Each chat's lines up to now stop showing to
   * me and its pin goes; the other person keeps theirs. A newer line brings the chat back with only what came after.
   * Unread lines stay unread for the writer (no "görüldü" from a delete). → { deleted }
   */
  async 'POST /api/conversations/delete'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const list = Array.isArray(b.with) ? b.with : [];
    if (list.length < 1 || list.length > DELETE_MAX) throw new HttpError(400, `Tek seferde 1–${DELETE_MAX} sohbet silinebilir`);
    const peers = [...new Set(list.map((x) => userId(x)))].filter((x) => x !== me.id);
    limit(`dm-delete:${me.id}`, 20, 'Çok hızlı siliyorsun, biraz bekle');
    const r = await db.query(
      `INSERT INTO dm_prefs (user_id, peer, cleared_upto)
       SELECT $1, p.peer, coalesce((SELECT max(m.id) FROM messages m
                                     WHERE (m.sender = $1 AND m.recipient = p.peer) OR (m.sender = p.peer AND m.recipient = $1)), 0)
         FROM unnest($2::uuid[]) AS p(peer) JOIN users u ON u.id = p.peer
       ON CONFLICT (user_id, peer) DO UPDATE SET cleared_upto = GREATEST(dm_prefs.cleared_upto, EXCLUDED.cleared_upto), pinned_at = NULL`,
      [me.id, peers],
    );
    return { deleted: r.rowCount };
  },

  async 'POST /api/messages/unsend'(req) {
    const me = await auth(req);
    limit(`unsend:${me.id}`, 20, 'Çok hızlı geri alıyorsun, biraz bekle');
    const id = int((await readJson(req)).id, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz mesaj');
    const peek = (await db.query('SELECT sender, recipient FROM messages WHERE id = $1', [id])).rows[0];
    if (!peek || peek.sender !== me.id) throw new HttpError(404, 'Mesaj bulunamadı');
    const row = await tx(async (c) => {
      // The accounts first, as a hold's answer (message-holds.mjs answerHolds) takes them: an answer can't settle while
      // it is being taken back.
      await c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[peek.sender, peek.recipient]]);
      const m = (await c.query('SELECT m.*, extract(epoch FROM now() - m.created_at) AS age FROM messages m WHERE m.id = $1 FOR UPDATE', [id])).rows[0];
      if (m.retracted_at) return m;
      if (Number(m.age) > UNSEND_SECONDS) throw Object.assign(new HttpError(409, 'Mesaj yalnız gönderdikten sonraki 2 dakika içinde geri alınabilir'), { extra: { code: 'unsend_late' } });
      const money = await c.query('SELECT 1 FROM message_holds WHERE message_id = $1 OR reply_id = $1 UNION ALL SELECT 1 FROM paid_events WHERE message_id = $1', [id]);
      if (money.rowCount || m.paid_opened_at || ['gift:', 'gift-'].includes(String(m.ref).slice(0, 5)) || !['manual', 'quick_reply'].includes(m.source))
        throw Object.assign(new HttpError(409, 'Ücreti ödenmiş ya da ücretli bir mesaja kazanç getirmiş mesaj geri alınamaz'), { extra: { code: 'unsend_paid' } });
      return (await c.query('UPDATE messages SET retracted_at = now() WHERE id = $1 RETURNING *', [id])).rows[0];
    });
    // The other's open chat drops it at once (newer apps; others read it on their next sync).
    line([peek.recipient], 'message_unsent', { from: me.id, id });
    return { message: out((await db.query(`${withEvent()} WHERE m.id = $1`, [row.id])).rows[0], me.id) };
  },

  async 'POST /api/messages/open'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz mesaj');
    const peek = (await db.query('SELECT sender, recipient, paid_price FROM messages WHERE id = $1', [id])).rows[0];
    if (!peek || peek.recipient !== me.id || peek.paid_price === null) throw new HttpError(404, 'Fotoğraf bulunamadı');
    // The price the card showed: a message's price never moves, so another one is a stale or broken screen.
    if (b.price !== Number(peek.paid_price)) throw Object.assign(new HttpError(409, 'Fiyat değişti'), { extra: { code: 'price_changed', price: Number(peek.paid_price) } });
    if (await blockedBetween(me.id, peek.sender)) throw new HttpError(403, 'Bu fotoğraf açılamaz');
    await tx(async (c) => {
      await c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[me.id, peek.sender]]);
      const m = (await c.query('SELECT *, paid_until <= now() AS late FROM messages WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (m.paid_opened_at) return; // a retry of an open that went through
      if (m.retracted_at || m.late) throw Object.assign(new HttpError(410, 'Fotoğrafın açılma süresi doldu'), { extra: { code: 'photo_expired' } });
      await payOneOnOne(c, { kind: 'message', payer: me.id, earner: m.sender, coins: Number(m.paid_price), ref: `photo:${id}`, label: 'Ücretli fotoğraf', income: `photo:${id}`, messageId: id });
      await c.query('UPDATE messages SET paid_opened_at = now() WHERE id = $1', [id]);
    });
    line([peek.sender], 'message_opened', { from: me.id, id });
    const coins = Number((await db.query('SELECT coins FROM users WHERE id = $1', [me.id])).rows[0].coins);
    return { message: out((await db.query(`${withEvent()} WHERE m.id = $1`, [id])).rows[0], me.id), coins };
  },

  async 'POST /api/messages/read'(req) {
    const me = await auth(req);
    const peer = userId((await readJson(req)).with);
    const r = await db.query('UPDATE messages SET read_at = now() WHERE recipient = $1 AND sender = $2 AND read_at IS NULL', [me.id, peer]);
    // The writer's open chat turns its ticks blue at once.
    if (r.rowCount) line([peer], 'message_read', { from: me.id });
    return { read: r.rowCount };
  },
};
