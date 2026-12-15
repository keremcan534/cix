// A room's Moderasyon geçmişi (the room's own audit log), for its owner and admins (and platform staff).
//
//   GET /api/room/modlog?room=<id>&before=<cursor>  → { rows, next }   newest first, MODLOG_PAGE rows a page
//
// The rows are the room's lines in sanction_audit_logs (sanctions.mjs audit), the log every room moderation action
// already writes with detail.room = the room's id: kicks and the blacklist (room_kick, room_unkick), room mutes and
// their lifting (apply / lift of a mute_room_* sanction), mic moves (room_seat_move / _remove), mic locks
// (room_seat_lock / _unlock), the mic queue's refusals (room_queue_reject), members (room_member_accept / _refuse /
// _remove), admins (room_admin_add / _rank / _remove, and room_admin_demote_cap: migration 261's one-Süper-Yönetici rule), DJs (room_dj_add / _remove), the room's settings
// (room_settings: which ones changed, never the password or the texts), the Patron koltuğu in Davet mode
// (room_boss_seat / _clear) and its closing (room_close), plus what
// platform staff took off the room (room_background_remove, room_cover_remove). Refused attempts (result 'denied')
// and sanctions only proposed are left out. Index sanction_audit_room (migration 206) reads a room's page alone.
//
// Each row: when (`at`), who (`by`: id, name, public number; platform staff and the automatic system show as
// "Similar Club ekibi" / "Otomatik sistem" to room staff, with no id), what (`text`, a Turkish sentence, and the
// action's code) and whom (`target`: id, name, public number, or null). `next` is the cursor of the next page (the
// last row's id) or null at the end.
import { HttpError, auth, db, limit, publicNoOf, UUID } from './core.mjs';
import { roomRow, rankOf } from './rooms.mjs';

export const MODLOG_PAGE = 50;

/** "30 dakika", "2 saat", "3 gün" for `minutes`. */
export function durationText(minutes) {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return '';
  if (m % 1440 === 0) return `${m / 1440} gün`;
  if (m % 60 === 0) return `${m / 60} saat`;
  return `${m} dakika`;
}

const SETTING = {
  title: 'oda adı',
  announcement: 'duyuru',
  password: 'oda kilidi',
  micCount: 'mikrofon sayısı',
  layoutId: 'düzen',
  micQueue: 'mikrofon kuyruğu',
  coverId: 'kapak',
  theme: 'tema',
  giftEffects: 'hediye efektleri',
  roomType: 'oda tipi',
};
const RULE = {
  slowMode: 'yavaş mod',
  words: 'kelime filtresi',
  bot: 'oda botu',
  joinMode: 'üyelik',
  manageMembers: 'üye yönetimi',
  manageFunctions: 'oda işlevleri yönetimi',
  micPermission: 'mikrofon izni',
  bossSeat: 'patron koltuğu',
  bossMode: 'patron koltuğu',
  ownerSeatOnly: '1. koltuk',
  autoRemoveDays: 'üye temizliği',
  limit: 'kişi sınırı',
  profileVisible: 'profil görünürlüğü',
  videoPrivacy: 'video gizliliği',
  entryEffects: 'giriş efektleri',
};

/** The Turkish sentence of one log row (`x`: action, detail, sanction_type). */
export function modlogText(x) {
  const d = x.detail ?? {};
  const seat = Number.isInteger(d.seat) ? `${d.seat + 1}. koltuk` : 'koltuk';
  switch (x.action) {
    case 'room_kick':
      return d.minutes == null ? 'Kara listeye ekledi' : `Odadan ${durationText(d.minutes)} çıkardı`;
    case 'room_unkick':
      return 'Giriş yasağını kaldırdı';
    case 'apply':
      return `${x.sanction_type === 'mute_room_voice' ? 'Sesli' : 'Yazılı'} susturdu${d.minutes == null ? ' (süresiz)' : ` (${durationText(d.minutes)})`}`;
    case 'lift':
      return `${x.sanction_type === 'mute_room_voice' ? 'Sesli' : 'Yazılı'} susturmayı kaldırdı`;
    case 'room_seat_move':
      return d.queue ? `Kuyruktan mikrofona aldı (${seat})` : `Mikrofonunu değiştirdi (${seat})`;
    case 'room_seat_remove':
      return 'Mikrofondan indirdi';
    case 'room_seat_lock':
      return `Mikrofonu kilitledi (${seat})`;
    case 'room_seat_unlock':
      return `Mikrofon kilidini açtı (${seat})`;
    case 'room_queue_reject':
      return 'Mikrofon isteğini reddetti';
    case 'room_member_accept':
      return 'Üyelik başvurusunu kabul etti';
    case 'room_member_refuse':
      return 'Üyelik başvurusunu reddetti';
    case 'room_member_remove':
      return 'Üyelikten çıkardı';
    case 'room_admin_add':
      return d.super ? 'Süper Yönetici yaptı' : 'Yönetici yaptı';
    case 'room_admin_rank':
      return d.super ? 'Süper Yönetici yaptı' : 'Yönetici yaptı (Süper Yönetici değil)';
    case 'room_admin_remove':
      return 'Yöneticilikten aldı';
    case 'room_admin_demote_cap':
      return 'Yönetici yaptı (odada tek Süper Yönetici olabilir)';
    case 'room_dj_add':
      return 'DJ yaptı';
    case 'room_dj_remove':
      return 'DJ’likten aldı';
    case 'room_settings': {
      const names = [
        ...(Array.isArray(d.changed) ? d.changed : []).map((k) => (k === 'password' ? (d.locked ? 'oda kilidi (açıldı)' : 'oda kilidi (kaldırıldı)') : SETTING[k])),
        ...(Array.isArray(d.rules) ? d.rules : []).map((k) => RULE[k] ?? 'oda kuralları'),
      ].filter(Boolean);
      return names.length ? `Oda ayarlarını değiştirdi: ${[...new Set(names)].join(', ')}` : 'Oda ayarlarını değiştirdi';
    }
    case 'room_boss_seat':
      return 'Patron koltuğuna oturttu';
    case 'room_boss_clear':
      return 'Patron koltuğundan kaldırdı';
    case 'room_close':
      return 'Odayı kapattı';
    case 'room_background_remove':
      return 'Oda arka planını kaldırdı';
    case 'room_cover_remove':
      return 'Oda kapağını kaldırdı';
    default:
      return 'Oda işlemi yaptı';
  }
}

const person = (id, name, no, deleted) => (id ? { id, name: deleted ? 'Silinmiş hesap' : (name ?? ''), publicNo: deleted ? null : publicNoOf({ public_no: no }) } : null);

export const roomModlogRoutes = {
  async 'GET /api/room/modlog'(req, url) {
    const me = await auth(req);
    const id = url.searchParams.get('room') ?? '';
    if (!UUID.test(id)) throw new HttpError(400, 'Geçersiz oda');
    const room = await roomRow(id);
    const platform = me.role === 'admin' || me.role === 'moderator';
    if (!platform && !(await rankOf(room, me.id))) throw new HttpError(403, 'Bu kaydı yalnızca oda sahibi ve yöneticiler görebilir');
    limit(`roommodlog:${me.id}`, 30, 'Çok sık baktın, biraz bekle');
    const raw = url.searchParams.get('before');
    const before = raw === null || raw === '' ? null : /^[1-9][0-9]{0,17}$/.test(raw) ? raw : undefined;
    if (before === undefined) throw new HttpError(400, 'Geçersiz sayfa');
    // Room mutes only: a platform sanction of another kind that names the room stays with the platform.
    const r = await db.query(
      `SELECT l.id, l.created_at, l.action, l.actor_role, l.detail, l.actor, l.target_user, s.sanction_type,
              a.name AS actor_name, a.public_no AS actor_no, a.deleted_at IS NOT NULL AS actor_deleted,
              t.name AS target_name, t.public_no AS target_no, t.deleted_at IS NOT NULL AS target_deleted
         FROM sanction_audit_logs l
         LEFT JOIN user_sanctions s ON s.id = l.sanction_id
         LEFT JOIN users a ON a.id = l.actor
         LEFT JOIN users t ON t.id = l.target_user
        WHERE l.detail->>'room' = $1 AND l.result = 'ok' AND l.action <> 'propose'
          AND (l.sanction_id IS NULL OR s.scope = 'room')
          AND ($2::bigint IS NULL OR l.id < $2::bigint)
        ORDER BY l.id DESC
        LIMIT $3`,
      [room.id, before, MODLOG_PAGE + 1],
    );
    const more = r.rows.length > MODLOG_PAGE;
    const rows = r.rows.slice(0, MODLOG_PAGE).map((x) => {
      const roomStaff = x.actor_role === 'room_owner' || x.actor_role === 'room_admin';
      const by = !x.actor
        ? { id: null, name: 'Otomatik sistem', publicNo: null }
        : roomStaff || platform
          ? person(x.actor, x.actor_name, x.actor_no, x.actor_deleted)
          : { id: null, name: 'Similar Club ekibi', publicNo: null };
      return {
        id: String(x.id),
        at: x.created_at.toISOString(),
        action: x.action,
        text: modlogText(x),
        by,
        target: person(x.target_user, x.target_name, x.target_no, x.target_deleted),
      };
    });
    return { rows, next: more ? rows[rows.length - 1].id : null };
  },
};
