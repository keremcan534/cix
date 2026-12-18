// Aile sohbeti (the owners' family spec §13, Aile Faz 2): the family's own chat. Answers, pins, deletes, photos,
// voice notes, a shared room, @mentions and announcements; Aile Asistanı's lines (family-assistant.mjs); the unread
// count; a manager's mute; and how the family may notify each person.
//
//   GET  /api/family/chat?after=&before=&v=2   → { messages, pins?, unread?, mutedUntil? }   (members only, oldest
//                                                first, at most 100; v=2: a newer app's fields and the assistant's lines)
//   POST /api/family/chat { text?, replyTo?, image?, voice?, room?, mentions?, announce? } → { message }
//   POST /api/family/chat/pin    { id, pin }    → { pins }      (Aile yetkileri: announce)
//   POST /api/family/chat/delete { id }         → { ok }        (my own line; a lower rank's with chat)
//   POST /api/family/chat/read   { id }         → { unread }
//   POST /api/family/mute   { userId, hours, reason? } → { until }   (chat: someone below my rank)
//   POST /api/family/unmute { userId }          → { ok }
//   GET  /api/family/prefs                      → { prefs }
//   POST /api/family/prefs { chat?, announcements?, assistant?, showOnProfile? } → { prefs }
//
// Older apps read the chat without v=2: only lines with an author that aren't deleted, a photo, voice note or room as
// its words ("📷 Fotoğraf"), exactly the fields they always had. Every change tells the members' newer phones on the
// live line (lineFamily: only lines that asked for it), so an older phone never re-reads everything for a chat line.
// Notifications: an announcement to everyone who wants them; a line that names me when the chat isn't off for me;
// every line only to those who chose "all" (family_prefs, default: mentions).
import { HttpError, assertClean, auth, db, env, int, limit, publicText, readJson, text, tx, userId } from './core.mjs';
import { notify } from './push.mjs';
import { assertMay } from './sanctions.mjs';
import { assertRankEmojiText } from './rank-emoji.mjs';
import { chatChanged } from './family-assistant.mjs';
import { chatScored } from './family-score.mjs';
import { iso, lockFamily, logFamily, memberIn, myMembership, rules } from './families.mjs';
import { rankStep, stripMentions } from './family-rules.mjs';
import { keyOf, readStored, removeFiles, storageOn, verifyUpload } from './media.mjs';
import { voiceCheck } from './voice-intro.mjs';
import { scanVoice, voiceRefusal, voiceScanOn } from './dm-voice-scan.mjs';
import { shownGender, shownGenderSql } from './woman-rule.mjs';

const PLACEHOLDER = { image: '📷 Fotoğraf', voice: '🎤 Sesli mesaj' };

/** My family's id and rank, or 403. */
async function mine(uid) {
  const m = await myMembership(uid);
  if (!m) throw new HttpError(403, 'Bir ailede değilsin');
  return { id: Number(m.family_id), rank: m.rank };
}

/** One of my own uploads of `kind` (media.mjs), or a 400. */
function ownUpload(url, kind, me) {
  const base = (env.S3_PUBLIC_URL ?? '').replace(/\/$/, '');
  const prefix = `${base}/${kind}/${me.id}/`;
  if (!base || typeof url !== 'string' || url.length > 500 || !url.startsWith(prefix) || !/^[A-Za-z0-9._-]+$/.test(url.slice(prefix.length))) throw new HttpError(400, kind === 'familyvoice' ? 'Geçersiz ses kaydı' : 'Geçersiz fotoğraf');
  return url;
}

const SELECT = () => `SELECT m.*, u.name, u.avatar_url, ${shownGenderSql('u')} AS gender,
                       rp.body AS rp_body, rp.kind AS rp_kind, rp.deleted_at AS rp_deleted, ru.name AS rp_name,
                       r.title AS room_title, r.closed_at AS room_closed
                  FROM family_messages m LEFT JOIN users u ON u.id = m.author
                  LEFT JOIN family_messages rp ON rp.id = m.reply_to LEFT JOIN users ru ON ru.id = rp.author
                  LEFT JOIN rooms r ON r.id = m.room_id`;

/** A line as a newer app reads it. A deleted line keeps its place, not its words or media. */
function view(x) {
  const deleted = !!x.deleted_at;
  return {
    id: String(x.id),
    author: x.author ? { id: x.author, name: x.name ?? '', avatarUrl: x.avatar_url ?? null, gender: x.gender ?? null } : null,
    text: deleted ? '' : x.body,
    createdAt: x.created_at,
    kind: x.kind,
    about: x.about ?? null,
    replyTo: x.reply_to ? { id: String(x.reply_to), name: x.rp_name ?? 'Aile Asistanı', text: x.rp_deleted ? 'Bu mesaj silindi' : PLACEHOLDER[x.rp_kind] ?? (x.rp_body ?? '').slice(0, 120) } : null,
    media: !deleted && x.media_url ? { url: x.media_url, ms: x.media_ms ?? null } : null,
    room: !deleted && x.room_id ? { id: x.room_id, title: x.room_title ?? '', open: !x.room_closed } : null,
    mentions: x.mentions ?? [],
    pinned: !!x.pinned_at && !deleted,
    deleted,
  };
}
/** A line as an older app reads it (the fields it always had). */
const oldView = (x) => ({ id: String(x.id), author: { id: x.author, name: x.name, avatarUrl: x.avatar_url ?? null, gender: x.gender ?? null }, text: x.body, createdAt: x.created_at });

const pinsOf = async (id, q = db) =>
  (await q.query(`${SELECT()} WHERE m.family_id = $1 AND m.pinned_at IS NOT NULL AND m.deleted_at IS NULL ORDER BY m.pinned_at DESC LIMIT $2`, [id, rules().pinsMax])).rows.map(view);

/** How many lines in my family I haven't read (not mine, not deleted; at most 99). */
export async function unreadOf(uid, id, q = db) {
  const r = await q.query(
    `SELECT count(*)::int AS n FROM (SELECT 1 FROM family_messages m
       WHERE m.family_id = $2 AND m.deleted_at IS NULL AND m.author IS DISTINCT FROM $1
         AND m.id > COALESCE((SELECT last_read FROM family_reads WHERE user_id = $1 AND family_id = $2), 0) LIMIT 99) x`,
    [uid, id],
  );
  return r.rows[0].n;
}

/** When my mute in family `id` ends (null: not muted). */
const muteOf = async (uid, id, q = db) => (await q.query('SELECT until FROM family_mutes WHERE family_id = $1 AND user_id = $2 AND until > now()', [id, uid])).rows[0]?.until ?? null;
const timeText = (d) => new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export const PREFS_DEFAULT = Object.freeze({ chat: 'mentions', announcements: true, assistant: true, showOnProfile: true });
export async function prefsOf(uid, q = db) {
  const p = (await q.query('SELECT chat, announcements, assistant, show_on_profile FROM family_prefs WHERE user_id = $1', [uid])).rows[0];
  return p ? { chat: p.chat, announcements: p.announcements, assistant: p.assistant, showOnProfile: p.show_on_profile } : { ...PREFS_DEFAULT };
}

/** Tells the members a new line wants told (after it is written). */
async function tellOf(id, me, msg, mentions, announce) {
  const f = (await db.query('SELECT name FROM families WHERE id = $1', [id])).rows[0];
  const rows = (
    await db.query('SELECT fm.user_id, COALESCE(p.chat, $2) AS chat, COALESCE(p.announcements, true) AS ann FROM family_members fm LEFT JOIN family_prefs p ON p.user_id = fm.user_id WHERE fm.family_id = $1 AND fm.user_id <> $3', [
      id,
      PREFS_DEFAULT.chat,
      me.id,
    ])
  ).rows;
  const named = new Set(mentions);
  const to = rows.filter((x) => (announce ? x.ann : x.chat === 'all' || (named.has(x.user_id) && x.chat !== 'off'))).map((x) => x.user_id);
  if (!to.length) return;
  const text = PLACEHOLDER[msg.kind] ?? msg.text;
  notify(to, { title: f?.name ?? 'Aile', body: announce ? `📌 ${me.name}: ${text}` : `${me.name}: ${text}`, data: { type: 'family_chat', family: String(id) } });
}

export const familyChatRoutes = {
  async 'GET /api/family/chat'(req, url) {
    const me = await auth(req);
    const { id } = await mine(me.id);
    const v2 = url.searchParams.get('v') === '2';
    const after = Number(url.searchParams.get('after') ?? 0);
    const before = Number(url.searchParams.get('before') ?? 0);
    if (!v2) {
      // An older app: lines with an author, not deleted, as it always read them.
      const r = await db.query(
        `SELECT * FROM (SELECT m.id, m.author, m.body, m.created_at, u.name, u.avatar_url, ${shownGenderSql('u')} AS gender
           FROM family_messages m JOIN users u ON u.id = m.author
          WHERE m.family_id = $1 AND m.id > $2 AND m.deleted_at IS NULL AND u.deleted_at IS NULL ORDER BY m.id DESC LIMIT 100) x ORDER BY id`,
        [id, Number.isSafeInteger(after) && after > 0 ? after : 0],
      );
      return { messages: r.rows.map(oldView) };
    }
    const args = [id];
    let where = 'm.family_id = $1 AND (u.id IS NULL OR u.deleted_at IS NULL)';
    if (Number.isSafeInteger(after) && after > 0) where += ` AND m.id > $${args.push(after)}`;
    if (Number.isSafeInteger(before) && before > 0) where += ` AND m.id < $${args.push(before)}`;
    const r = await db.query(`SELECT * FROM (${SELECT()} WHERE ${where} ORDER BY m.id DESC LIMIT 100) x ORDER BY id`, args);
    return { messages: r.rows.map(view), pins: await pinsOf(id), unread: await unreadOf(me.id, id), mutedUntil: iso(await muteOf(me.id, id)) };
  },

  async 'POST /api/family/chat'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const { id } = await mine(me.id);
    await assertMay(me, 'post');
    limit(`family-chat:${me.id}`, 30, 'Çok hızlı yazıyorsun, biraz bekle');
    const status = (await db.query('SELECT status FROM families WHERE id = $1', [id])).rows[0]?.status;
    if (status === 'suspended') throw new HttpError(403, 'Bu aile yönetim tarafından askıya alındı; sohbete şu an yazılamaz');
    const muted = await muteOf(me.id, id);
    if (muted) throw Object.assign(new HttpError(403, `Aile sohbetinde ${timeText(muted)}’e kadar susturuldun`), { extra: { code: 'family_muted', until: iso(muted) } });

    // What kind of line: a photo, a voice note, a shared room, an announcement or words.
    const r = rules();
    let kind = 'text';
    let media = null;
    let mediaMs = null;
    let room = null;
    if (b.image !== undefined && b.image !== null) {
      kind = 'image';
      media = ownUpload(b.image, 'familychat', me);
      await verifyUpload(media, 'familychat');
    } else if (b.voice !== undefined && b.voice !== null) {
      kind = 'voice';
      if (!storageOn()) throw new HttpError(503, 'Sesli mesaj şu an gönderilemiyor');
      media = ownUpload(b.voice, 'familyvoice', me);
      await verifyUpload(media, 'familyvoice');
      const file = await readStored(keyOf(media, me.id), 3 * 1024 * 1024);
      const check = voiceCheck(file, r.voiceSeconds * 1000);
      if (!check.ok) {
        removeFiles([media], me.id);
        throw new HttpError(400, check.why);
      }
      mediaMs = check.ms;
      // Its words through the contact filter, as a typed line's (dm-voice-scan.mjs); a scan that fails lets it go.
      if (voiceScanOn()) {
        const s = await scanVoice(file);
        if (s.state === 'hit') {
          removeFiles([media], me.id);
          throw await voiceRefusal(me.id, s, 'family.voice');
        }
      }
    } else if (b.room !== undefined && b.room !== null) {
      kind = 'room';
      const x = typeof b.room === 'string' && /^[0-9a-f-]{36}$/.test(b.room) ? (await db.query('SELECT id, title FROM rooms WHERE id = $1 AND closed_at IS NULL', [b.room])).rows[0] : null;
      if (!x) throw new HttpError(404, 'Bu oda kapalı ya da yok');
      room = x;
    } else if (b.announce === true) kind = 'announcement';
    const typed = b.text === undefined || b.text === null || String(b.text).trim() === '' ? null : b.text;
    if (!typed && (kind === 'text' || kind === 'announcement')) throw new HttpError(400, 'Mesaj boş olamaz');
    // The members' @names aren't contact handles: the filter reads them as plain names (the line keeps them).
    const names = typed && String(typed).includes('@') ? (await db.query('SELECT u.name FROM family_members fm JOIN users u ON u.id = fm.user_id WHERE fm.family_id = $1', [id])).rows.map((x) => x.name) : [];
    const written = typed ? text(typed, 1, kind === 'announcement' ? 200 : 500, kind === 'announcement' ? 'Duyuru' : 'Mesaj') : null;
    if (written) await assertClean(stripMentions(written, names), me, 'family.chat', 'text');
    // Rütbe Emojileri: only a Rütbe that opens them sends one (rank-emoji.mjs).
    if (written) await assertRankEmojiText(db, me.id, written);
    const body = written
      ? written
      : kind === 'room'
        ? `🎙️ ${room.title || 'Bir oda'}`.slice(0, 500)
        : PLACEHOLDER[kind];
    const mentions = Array.isArray(b.mentions) ? [...new Set(b.mentions.filter((x) => typeof x === 'string'))].slice(0, 10) : [];
    const replyTo = b.replyTo === undefined || b.replyTo === null ? null : int(Number(b.replyTo), 1, Number.MAX_SAFE_INTEGER);
    if (b.replyTo !== undefined && b.replyTo !== null && !replyTo) throw new HttpError(400, 'Geçersiz yanıt');

    const row = await tx(async (c) => {
      await lockFamily(c, id);
      if (kind === 'announcement') await memberIn(c, me.id, id, 'announce');
      if (replyTo && !(await c.query('SELECT 1 FROM family_messages WHERE id = $1 AND family_id = $2 AND deleted_at IS NULL', [replyTo, id])).rowCount) throw new HttpError(404, 'Yanıtlanan mesaj artık yok');
      const named = mentions.length ? (await c.query('SELECT user_id FROM family_members WHERE family_id = $1 AND user_id = ANY($2::uuid[])', [id, mentions.filter((x) => /^[0-9a-f-]{36}$/.test(x))])).rows.map((x) => x.user_id) : [];
      const m = (
        await c.query(
          `INSERT INTO family_messages (family_id, author, body, kind, reply_to, media_url, media_ms, room_id, mentions, pinned_at, pinned_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $4 = 'announcement' THEN now() END, CASE WHEN $4 = 'announcement' THEN $2::uuid END) RETURNING id`,
          [id, me.id, body, kind, replyTo, media, mediaMs, room?.id ?? null, named],
        )
      ).rows[0];
      if (kind === 'announcement') {
        // The main announcement too, which older apps and the family's page show; and the oldest pins step down.
        await c.query('UPDATE families SET announcement = $2 WHERE id = $1', [id, body]);
        await c.query(
          'UPDATE family_messages SET pinned_at = NULL, pinned_by = NULL WHERE family_id = $1 AND pinned_at IS NOT NULL AND id NOT IN (SELECT id FROM family_messages WHERE family_id = $1 AND pinned_at IS NOT NULL AND deleted_at IS NULL ORDER BY pinned_at DESC LIMIT $2)',
          [id, r.pinsMax],
        );
      }
      // Writing marks the chat read up to my own line.
      await c.query('INSERT INTO family_reads (user_id, family_id, last_read) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET family_id = EXCLUDED.family_id, last_read = GREATEST(CASE WHEN family_reads.family_id = EXCLUDED.family_id THEN family_reads.last_read ELSE 0 END, EXCLUDED.last_read), updated_at = now()', [me.id, id, m.id]);
      return { id: m.id, named };
    });
    const message = view((await db.query(`${SELECT()} WHERE m.id = $1`, [row.id])).rows[0]);
    // Aile Faz 3: a valid line gives chat points; an answer or a mention counts the people talked to today.
    const replyAuthor = replyTo ? (await db.query('SELECT author FROM family_messages WHERE id = $1', [replyTo])).rows[0]?.author : null;
    await chatScored(me.id, id, { id: row.id, text: body, kind, replyAuthor, mentions: row.named }).catch((e) => console.error('family chat points', e.message));
    chatChanged(id, { id: message.id });
    void tellOf(id, me, message, row.named, kind === 'announcement').catch(() => {});
    return { message };
  },

  async 'POST /api/family/chat/pin'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const msg = int(Number(b.id), 1, Number.MAX_SAFE_INTEGER);
    if (!msg) throw new HttpError(400, 'Geçersiz mesaj');
    const { id } = await mine(me.id);
    await tx(async (c) => {
      const f = await lockFamily(c, id);
      if (f.status === 'suspended') throw new HttpError(403, 'Bu aile yönetim tarafından askıya alındı');
      await memberIn(c, me.id, id, 'announce');
      const r = await c.query(`UPDATE family_messages SET pinned_at = ${b.pin === false ? 'NULL' : 'now()'}, pinned_by = $3 WHERE id = $1 AND family_id = $2 AND deleted_at IS NULL RETURNING id`, [msg, id, b.pin === false ? null : me.id]);
      if (!r.rowCount) throw new HttpError(404, 'Bu mesaj artık yok');
      if (b.pin !== false)
        await c.query(
          'UPDATE family_messages SET pinned_at = NULL, pinned_by = NULL WHERE family_id = $1 AND pinned_at IS NOT NULL AND id NOT IN (SELECT id FROM family_messages WHERE family_id = $1 AND pinned_at IS NOT NULL AND deleted_at IS NULL ORDER BY pinned_at DESC LIMIT $2)',
          [id, rules().pinsMax],
        );
    });
    chatChanged(id);
    return { pins: await pinsOf(id) };
  },

  /** Deletes a line: my own any time; someone else's (or the assistant's) when my rank may and theirs is below mine. */
  async 'POST /api/family/chat/delete'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const msg = int(Number(b.id), 1, Number.MAX_SAFE_INTEGER);
    if (!msg) throw new HttpError(400, 'Geçersiz mesaj');
    const { id } = await mine(me.id);
    await tx(async (c) => {
      await lockFamily(c, id);
      const m = (await c.query('SELECT m.author, m.deleted_at, fm.rank FROM family_messages m LEFT JOIN family_members fm ON fm.user_id = m.author AND fm.family_id = m.family_id WHERE m.id = $1 AND m.family_id = $2', [msg, id])).rows[0];
      if (!m || m.deleted_at) throw new HttpError(404, 'Bu mesaj artık yok');
      if (m.author !== me.id) {
        const my = await memberIn(c, me.id, id, 'chat');
        // A line of someone no longer in the family counts as the lowest rank's.
        if (m.author && rankStep(m.rank ?? 'uye') <= my.step) throw new HttpError(403, 'Bu mesajı silemezsin: yazanın rütbesi seninkinden aşağıda değil');
        await logFamily(c, id, 'chat_deleted', { actor: me.id, target: m.author, detail: { message: String(msg) }, scope: 'manage' });
      }
      await c.query('UPDATE family_messages SET deleted_at = now(), deleted_by = $2, pinned_at = NULL, pinned_by = NULL WHERE id = $1', [msg, me.id]);
    });
    chatChanged(id, { id: String(msg) });
    return { ok: true };
  },

  async 'POST /api/family/chat/read'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const upTo = int(Number(b.id), 0, Number.MAX_SAFE_INTEGER) ?? 0;
    const { id } = await mine(me.id);
    await db.query(
      `INSERT INTO family_reads (user_id, family_id, last_read) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET family_id = EXCLUDED.family_id,
         last_read = CASE WHEN family_reads.family_id = EXCLUDED.family_id THEN GREATEST(family_reads.last_read, EXCLUDED.last_read) ELSE EXCLUDED.last_read END, updated_at = now()`,
      [me.id, id, upTo],
    );
    return { unread: await unreadOf(me.id, id) };
  },

  /** Mutes someone below my rank in the family chat for `hours` (the platform's own mutes are apart). */
  async 'POST /api/family/mute'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const who = userId(b.userId);
    if (who === me.id) throw new HttpError(400, 'Kendini susturamazsın');
    const max = rules().muteMaxHours;
    const hours = int(Number(b.hours), 1, max);
    if (!hours) throw new HttpError(400, `Susturma 1 ile ${max} saat arasında olmalı`);
    const reason = b.reason === undefined || b.reason === null ? '' : await publicText(b.reason, 0, 200, 'Gerekçe', me, 'family.mute', 'reason');
    const { id } = await mine(me.id);
    const out = await tx(async (c) => {
      const f = await lockFamily(c, id);
      const my = await memberIn(c, me.id, id, 'chat');
      const them = (await c.query('SELECT rank FROM family_members WHERE user_id = $1 AND family_id = $2', [who, id])).rows[0];
      if (!them) throw new HttpError(404, 'Bu kişi bu ailede değil');
      if (rankStep(them.rank) <= my.step) throw new HttpError(403, 'Bu kişiyi susturamazsın: rütbesi seninkinden aşağıda değil');
      const r = await c.query(
        `INSERT INTO family_mutes (family_id, user_id, until, muted_by, reason) VALUES ($1, $2, now() + make_interval(hours => $3::int), $4, $5)
         ON CONFLICT (family_id, user_id) DO UPDATE SET until = EXCLUDED.until, muted_by = EXCLUDED.muted_by, reason = EXCLUDED.reason, created_at = now() RETURNING until`,
        [id, who, hours, me.id, reason],
      );
      await logFamily(c, id, 'muted', { actor: me.id, target: who, detail: { hours, reason }, scope: 'manage' });
      return { until: r.rows[0].until, name: f.name };
    });
    // A sanction is never muted like the chat itself (kind 'family_status' is required); data.type stays for older apps.
    notify([who], { title: out.name, body: `Aile sohbetinde ${timeText(out.until)}’e kadar susturuldun${reason ? `. Gerekçe: ${reason}` : ''}`, data: { type: 'family_chat', family: String(id) }, kind: 'family_status' });
    return { until: iso(out.until) };
  },

  async 'POST /api/family/unmute'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const who = userId(b.userId);
    const { id } = await mine(me.id);
    if (who === me.id) throw new HttpError(403, 'Kendi susturmanı kaldıramazsın; seni susturan ya da Reis kaldırabilir');
    await tx(async (c) => {
      await lockFamily(c, id);
      const my = await memberIn(c, me.id, id, 'chat');
      // Only what I could have given myself: someone below my rank, muted by me or by someone not above me.
      const m = (
        await c.query(
          `SELECT t.rank AS them, x.muted_by, b.rank AS by_rank FROM family_mutes x
             LEFT JOIN family_members t ON t.family_id = x.family_id AND t.user_id = x.user_id
             LEFT JOIN family_members b ON b.family_id = x.family_id AND b.user_id = x.muted_by
            WHERE x.family_id = $1 AND x.user_id = $2`,
          [id, who],
        )
      ).rows[0];
      if (m && m.them && rankStep(m.them) <= my.step) throw new HttpError(403, 'Bu susturmayı kaldıramazsın: kişinin rütbesi seninkinden aşağıda değil');
      if (m && m.muted_by !== me.id && m.by_rank && rankStep(m.by_rank) < my.step) throw new HttpError(403, 'Bu susturmayı senden yetkili biri verdi; o ya da daha yetkili biri kaldırabilir');
      const r = await c.query('DELETE FROM family_mutes WHERE family_id = $1 AND user_id = $2', [id, who]);
      if (r.rowCount) await logFamily(c, id, 'unmuted', { actor: me.id, target: who, scope: 'manage' });
    });
    return { ok: true };
  },

  async 'GET /api/family/prefs'(req) {
    const me = await auth(req);
    return { prefs: await prefsOf(me.id) };
  },

  async 'POST /api/family/prefs'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const p = await prefsOf(me.id);
    if (b.chat !== undefined) {
      if (!['all', 'mentions', 'off'].includes(b.chat)) throw new HttpError(400, 'Sohbet bildirimi: all, mentions ya da off');
      p.chat = b.chat;
    }
    for (const k of ['announcements', 'assistant', 'showOnProfile']) {
      if (b[k] === undefined) continue;
      if (typeof b[k] !== 'boolean') throw new HttpError(400, 'Geçersiz tercih');
      p[k] = b[k];
    }
    await db.query(
      `INSERT INTO family_prefs (user_id, chat, announcements, assistant, show_on_profile) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id) DO UPDATE SET chat = EXCLUDED.chat, announcements = EXCLUDED.announcements, assistant = EXCLUDED.assistant, show_on_profile = EXCLUDED.show_on_profile, updated_at = now()`,
      [me.id, p.chat, p.announcements, p.assistant, p.showOnProfile],
    );
    return { prefs: p };
  },
};

