// Oda seviyeleri (the finance panel's one screen for what each room level gives; owners, 1 Jan 2027: "hangi seviyeye ne
// verildiği, hangi seviyede ne açıldığı: değiştir, ekle"; docs/SEVIYE_AYARLARI.md › Oda seviyeleri).
//
//   GET  /api/admin/room-levels          → { rev, state, defaults, suggested, items, limits, rooms, newLayouts }
//   POST /api/admin/room-levels/preview  { state }                        → { changes, effects, loses, rev }
//   POST /api/admin/room-levels/save     { state, reason, rev, confirm? } → { id, changes, effects, rev, state }
//   GET  /api/admin/room-levels/history  ?before=<id>                     → { rows, next }
//   POST /api/admin/room-levels/undo     { id, reason?, rev?, dryRun?, confirm? } → as the preview, then as the save
//
// `state` is the whole screen in one shape, whatever keeps each value:
//   levels [{ level, points, name, people, staff, supers, dj, mics, seatColors }] · opens { key: level | null } (null: closed) ·
//   rules { agencyMics, eventMinLevel, openWealth }
// keys: 'layout:<id>', 'theme:<id>', 'bg:<id>' (a free background), 'right:<…>', 'frame:<…>' (room-level-rules.mjs).
//
// Each value keeps its one store: people, Patron koltuğu, Mikrofon izni, Oda Efsanesi, the event minimum and the
// Cömertlik to open a room are Canlı ayarlar (live-settings.mjs writeLiveIn: in its history too); a free background's
// level is room_bgs; the rest is level_settings 'room'. A save writes all of them in one transaction, or none.
//
// A save answers 409 { code: 'stale' } when anything on the screen changed since `rev` was read, and 409 { code:
// 'confirm', … } when rooms lose something and confirm isn't true. Nobody is thrown off a mic or out of a room by a
// save: a room keeps the layout, background, admins and DJs it has; only the next choice follows the new levels. A
// password below its new level is taken off by vip-lapse.mjs's sweep, as when a VIP ends.
import crypto from 'node:crypto';

import { HttpError, auth, clientIp, db, int, limit, readJson, text, tx } from './core.mjs';
import { DEFAULTS, docsNow, refreshLevels, roomDoc, roomLevelOf } from './levels.mjs';
import { live, refreshLive, writeLiveIn } from './live-settings.mjs';
import { panelDetail } from './panel.mjs';
import { allRoomBgs, appRoomBg, refreshRoomBgs, setRow } from './room-bgs.mjs';
import { checkRoomDoc } from './room-level-check.mjs';
import { LAYOUTS, LIMITS, NEW_LAYOUTS_SINCE, OPEN_KEYS, RIGHTS, ROOM_LEVELS, openDef, roomSuggested, versionAtLeast } from './room-level-rules.mjs';
import { ROOM_MEMBER_CAPS, rulesOf } from './room-rules.mjs';
import { mayLockNow } from './vip-lapse.mjs';

const LIVE_RIGHTS = RIGHTS.filter((r) => r.live);
const LIVE_FIELD = { room_boss_min_level: 'roomBossMinLevel', room_mic_min_level: 'roomMicMinLevel', title_room_level: 'titleRoomLevel' };
const bad = (message) => new HttpError(400, message);
const fmt = (n) => Number(n).toLocaleString('tr-TR');
const conflict = (message, extra) => Object.assign(new HttpError(409, message), { extra });
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}

// --- The screen's state from the stores ----------------------------------------------------------------------------
const freeBgs = () => allRoomBgs().filter((x) => x.section === 'free');
function stateOf(doc, s, bgs) {
  return {
    levels: doc.levels.map((l, i) => ({ ...l, people: s[`roomCapLv${i + 1}`] })),
    opens: {
      ...doc.opens,
      ...Object.fromEntries(LIVE_RIGHTS.map((r) => [r.key, doc.off[r.off] ? null : s[LIVE_FIELD[r.live]]])),
      ...Object.fromEntries(bgs.map((b) => [`bg:${b.id}`, b.sale ? b.minLevel : null])),
    },
    rules: { agencyMics: doc.agencyMics, eventMinLevel: s.eventMinRoomLevel, openWealth: s.roomOpenMinWealth },
  };
}
const stateNow = () => stateOf(roomDoc(), live(), freeBgs());
/** As the app and the server were built (the panel's "ilk hâli" beside a changed value). */
const defaultState = () =>
  stateOf(
    DEFAULTS.room,
    { ...Object.fromEntries(ROOM_MEMBER_CAPS.map((n, i) => [`roomCapLv${i + 1}`, n])), roomBossMinLevel: 3, roomMicMinLevel: 4, titleRoomLevel: 10, eventMinRoomLevel: 1, roomOpenMinWealth: 10 },
    freeBgs().map((b) => appRoomBg(b.id) ?? b),
  );
/** The layouts a phone must be new enough for may be opened once Zorunlu sürüm is at least their first version. */
const newLayoutsOpen = () => versionAtLeast(live().minVersion, NEW_LAYOUTS_SINCE);
/** What the owners approved on 1 Jan 2027, on top of what is there now; the new layouts only once they may be opened. */
function suggestedState() {
  const now = stateNow();
  const next = stateOf(roomSuggested(roomDoc()), live(), freeBgs());
  if (!newLayoutsOpen()) for (const l of LAYOUTS) if (l.isNew) next.opens[`layout:${l.id}`] = now.opens[`layout:${l.id}`];
  return next;
}
const keyOrder = (v) => (Array.isArray(v) ? v.map(keyOrder) : obj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, keyOrder(v[k])])) : v);
const revOf = (state) => crypto.createHash('sha256').update(JSON.stringify(keyOrder(state))).digest('base64url').slice(0, 20);

/** What may be put at a level, for the screen: its group, name, and whether it is fixed or new. */
function itemsNow() {
  return [
    ...RIGHTS.map((r) => ({ key: r.key, group: r.key.startsWith('frame:') ? 'frame' : 'right', name: r.name, ...(r.isNew && { isNew: true }) })),
    ...OPEN_KEYS.filter((k) => k.startsWith('layout:') || k.startsWith('theme:')).map((k) => {
      const d = openDef(k);
      return { key: k, group: d.group, name: d.name, ...(d.isNew && { isNew: true, needsVersion: NEW_LAYOUTS_SINCE }) };
    }),
    { key: 'theme:sade', group: 'theme', name: 'Sade', fixed: 1 },
    ...freeBgs().map((b) => ({ key: `bg:${b.id}`, group: 'bg', name: b.name })),
  ];
}
const GROUP_WORD = { audio: 'Ses düzeni', pk: 'PK düzeni', video: 'Video düzeni', cinema: 'Sinema düzeni', couple: 'Çift Odası', theme: 'Etkinlik teması', bg: 'Arka plan', right: '', frame: '' };
const itemName = (key) => {
  const x = itemsNow().find((i) => i.key === key);
  return x ? [GROUP_WORD[x.group], x.name].filter(Boolean).join(': ') : key;
};

// --- Checking ------------------------------------------------------------------------------------------------------
const whole = (v, min, max, what) => {
  const n = int(v, min, max);
  if (n === null) throw bad(`${what} ${fmt(min)} ile ${fmt(max)} arasında tam sayı olmalı`);
  return n;
};
/** The screen's state checked: every level and rule there, each opening a level or closed. A key unknown here is refused. */
function checkState(raw) {
  const v = obj(raw);
  if (!v || !Array.isArray(v.levels) || !obj(v.opens) || !obj(v.rules)) throw bad('Oda seviyeleri eksik; sayfayı yenileyip tekrar dene');
  const now = stateNow();
  for (const k of Object.keys(v.opens)) if (k !== 'theme:sade' && !Object.hasOwn(now.opens, k)) throw bad('Listede olmayan bir özellik var; sayfayı yenileyip tekrar dene');
  const doc = checkRoomDoc({ levels: v.levels, opens: v.opens, agencyMics: v.rules.agencyMics }, roomDoc());
  const opens = {};
  for (const k of Object.keys(now.opens)) {
    const x = Object.hasOwn(v.opens, k) ? v.opens[k] : now.opens[k];
    opens[k] = x === null ? null : whole(x, 1, ROOM_LEVELS, `${itemName(k)}: seviye`);
  }
  const shut = newLayoutsOpen() ? [] : LAYOUTS.filter((l) => l.isNew && opens[`layout:${l.id}`] !== null && now.opens[`layout:${l.id}`] === null);
  if (shut.length) throw bad(`${itemName(`layout:${shut[0].id}`)} henüz açılamaz: eski sürümlerde oda bozuk görünür. ${NEW_LAYOUTS_SINCE} sürümü zorunlu olunca açılır`);
  return {
    levels: doc.levels.map((l, i) => {
      const people = whole(v.levels[i]?.people, 10, 5_000, `Oda Lv.${i + 1}: kişi sayısı`);
      if (people % 10) throw bad(`Oda Lv.${i + 1}: kişi sayısı 10'un katı olmalı`);
      return { ...l, people };
    }),
    opens,
    rules: { agencyMics: doc.agencyMics, eventMinLevel: whole(v.rules.eventMinLevel, 1, ROOM_LEVELS, 'Etkinlik başvurusu için oda seviyesi'), openWealth: whole(v.rules.openWealth, 0, 50, 'Oda açmak için Cömertlik seviyesi') },
  };
}

// --- What changes, and for how many rooms --------------------------------------------------------------------------
const FIELD_WORD = { points: 'XP', name: 'seviye adı', people: 'kişi', staff: 'yetkili', supers: 'Süper Yönetici', dj: 'DJ', mics: 'klasik mikrofon', seatColors: 'ücretsiz koltuk rengi' };
const RULE_WORD = { agencyMics: 'Ajans odasının mikrofonu', eventMinLevel: 'Etkinlik başvurusu için oda seviyesi', openWealth: 'Oda açmak için Cömertlik seviyesi' };
function changesOf(a, b) {
  const out = [];
  for (const [i, l] of a.levels.entries())
    for (const f of Object.keys(FIELD_WORD)) if (l[f] !== b.levels[i][f]) out.push({ path: `levels.${i + 1}.${f}`, label: `Lv.${i + 1} ${FIELD_WORD[f]}`, before: l[f], after: b.levels[i][f] });
  for (const k of Object.keys(a.opens)) if (a.opens[k] !== b.opens[k]) out.push({ path: `opens.${k}`, label: itemName(k), before: a.opens[k], after: b.opens[k] });
  for (const k of Object.keys(RULE_WORD)) if (a.rules[k] !== b.rules[k]) out.push({ path: `rules.${k}`, label: RULE_WORD[k], before: a.rules[k], after: b.rules[k] });
  return out;
}
/** `state` with each path set to its value (an undo). A path no longer there is left out. */
function withPaths(state, list) {
  const next = structuredClone(state);
  for (const { path, value } of list) {
    const [, part, rest] = /^(levels|opens|rules)\.(.+)$/.exec(path) ?? [];
    if (part === 'levels') {
      const [n, f] = rest.split('.');
      if (next.levels[n - 1] && f in next.levels[n - 1]) next.levels[n - 1][f] = value;
    } else if (part && Object.hasOwn(next[part], rest)) next[part][rest] = value;
  }
  return next;
}
const levelIn = (levels, xp) => levels.reduce((n, l) => (xp >= l.points ? l.level : n), 1);
/** Every open room (a resting one too) with what it uses now. */
const openRooms = async () =>
  (
    await db.query(
      `SELECT r.id, r.owner, r.layout_id, r.bg_id, r.rules, r.password_hash IS NOT NULL AS locked, u.room_xp, u.svip_xp,
              r.cover_anim_url IS NOT NULL AS anim,
              (SELECT count(*)::int FROM room_admins a JOIN users x ON x.id = a.user_id WHERE a.room_id = r.id AND a.user_id <> r.owner AND x.deleted_at IS NULL) AS admins,
              (SELECT count(*)::int FROM room_admins a JOIN users x ON x.id = a.user_id WHERE a.room_id = r.id AND a.super AND a.user_id <> r.owner AND x.deleted_at IS NULL) AS supers,
              (SELECT count(*)::int FROM room_djs d WHERE d.room_id = r.id) AS djs
         FROM rooms r JOIN users u ON u.id = r.owner WHERE r.closed_at IS NULL`,
    )
  ).rows.map((r) => ({ ...r, xp: Number(r.room_xp), rules: rulesOf(r.rules) }));

/** What the change does, in sentences: [{ tone: 'loss' | 'gain' | 'note', text }]. */
async function effectsOf(a, b, changes) {
  const rooms = (await openRooms()).map((r) => ({ ...r, was: levelIn(a.levels, r.xp), now: levelIn(b.levels, r.xp) }));
  const count = (fn) => rooms.filter(fn).length;
  const out = [];
  const say = (tone, t) => out.push({ tone, text: t });
  const down = count((r) => r.now < r.was);
  const up = count((r) => r.now > r.was);
  if (down) say('loss', `${down} odanın seviyesi düşer`);
  if (up) say('gain', `${up} odanın seviyesi yükselir`);
  const idle = [];
  for (const c of changes.filter((x) => x.path.startsWith('opens.'))) {
    const key = c.path.slice(6);
    const has = (level, at) => at !== null && level >= at;
    // By the levels as they will be, so a level that moved isn't counted again for each thing it opens.
    const lose = rooms.filter((r) => has(r.now, c.before) && !has(r.now, c.after));
    const gain = count((r) => !has(r.now, c.before) && has(r.now, c.after));
    if (gain) say('gain', key === 'right:celebrate' ? `${c.label}: şu an ${gain} oda bu seviyede; bundan sonra ulaşan oda duyurulur` : `${c.label}: ${gain} oda daha kazanır`);
    if (!lose.length) {
      if (!gain) idle.push(c.label);
      continue;
    }
    if (key === 'right:lock') {
      let off = 0;
      for (const r of lose) if (r.locked && !(await mayLockNow({ id: r.owner, svip_xp: r.svip_xp, room_xp: -1 }).catch(() => false))) off++;
      say('loss', `${c.label}: ${lose.length} oda kaybeder${off ? `; ${off} odanın şifresi 10 dakika içinde kalkar ve sahibine haber gider` : ''}. VIP ya da Rütbe ile şifre koyanlar etkilenmez`);
      continue;
    }
    const using = key.startsWith('layout:')
      ? lose.filter((r) => r.layout_id === key.slice(7)).length
      : key.startsWith('bg:')
        ? lose.filter((r) => r.bg_id === key.slice(3)).length
        : key === 'right:boss'
          ? lose.filter((r) => r.rules.bossSeat).length
          : key === 'right:mic'
            ? lose.filter((r) => r.rules.micPermission === 'members').length
            : key === 'right:cover'
              ? lose.filter((r) => r.anim).length
              : 0;
    const after = key === 'right:boss' ? 'çalışmaz olur' : key === 'right:cover' ? 'sabit resme döner (Rütbesi varsa kalır)' : 'kendi değiştirene kadar kalır';
    say('loss', `${c.label}: ${lose.length} oda kaybeder${using ? `; şu an kullanan ${using} odada ${after}` : ''}`);
  }
  if (idle.length) say('note', idle.length === 1 ? `${idle[0]}: bugün hiçbir açık odayı değiştirmez` : `${idle.length} özellik bugün hiçbir açık odayı değiştirmez; o seviyeye çıkan oda kullanır`);
  const at = (s, r, f) => s.levels[r.now - 1][f];
  const less = (f) => changes.some((c) => c.path.endsWith(`.${f}`) && c.after < c.before);
  if (less('staff')) {
    const n = count((r) => r.admins + 1 > at(b, r, 'staff') && r.admins + 1 <= at(a, r, 'staff'));
    say('loss', `Yetkili sayısı azalıyor: ${n ? `${n} odada fazla yetkili var, kalırlar ama yenisi eklenemez` : 'şu an sınırı aşan oda yok'}`);
  }
  if (less('supers')) {
    const n = count((r) => r.supers > at(b, r, 'supers') && r.supers <= at(a, r, 'supers'));
    say('loss', `Süper Yönetici sayısı azalıyor: ${n ? `${n} odada fazlası var, kalırlar ama yenisi eklenemez` : 'şu an sınırı aşan oda yok'}`);
  }
  if (less('dj')) {
    const n = count((r) => r.djs > at(b, r, 'dj') && r.djs <= at(a, r, 'dj'));
    say('loss', `DJ sayısı azalıyor: ${n ? `${n} odada fazla DJ var, kalırlar ama yenisi eklenemez` : 'şu an sınırı aşan oda yok'}`);
  }
  if (less('people')) say('loss', 'Kişi sayısı azalıyor: içeride olan kimse çıkarılmaz, dolu odaya yeni kişi giremez');
  if (less('mics') || changes.some((c) => c.path === 'rules.agencyMics' && c.after < c.before)) say('loss', 'Klasik mikrofon sayısı azalıyor: fazla mikrofonda oturan kişi boş mikrofona ya da Balkona geçer');
  if (less('seatColors')) say('loss', 'Ücretsiz koltuk rengi azalıyor: alınmış renkler süresi bitene kadar kalır');
  for (const f of ['people', 'staff', 'supers', 'dj', 'mics', 'seatColors'])
    for (let i = 1; i < ROOM_LEVELS; i++)
      if (b.levels[i][f] < b.levels[i - 1][f] && !(a.levels[i][f] < a.levels[i - 1][f])) say('note', `Dikkat: Lv.${i + 1} ${FIELD_WORD[f]} (${fmt(b.levels[i][f])}) Lv.${i} değerinden (${fmt(b.levels[i - 1][f])}) az`);
  if (changes.some((c) => c.path.endsWith('.supers') && c.after > c.before)) say('note', 'Birden çok Süper Yönetici telefonlarda yeni sürümle eklenir');
  if (changes.some((c) => /\.(name|mics)$/.test(c.path) || c.path === 'rules.agencyMics')) say('note', 'Seviye adı ve klasik mikrofon sayısı telefonlarda yeni sürümle görünür');
  return out;
}
async function previewOf(next) {
  const now = stateNow();
  const changes = changesOf(now, next);
  if (!changes.length) throw bad('Değişiklik yok');
  const effects = await effectsOf(now, next, changes);
  return { changes, effects, loses: effects.some((e) => e.tone === 'loss'), rev: revOf(now) };
}

// --- Saving --------------------------------------------------------------------------------------------------------
/** Reads the three stores again, so what is compared is what is saved (another process's save too). */
const fresh = () => Promise.all([refreshLevels(), refreshLive(), refreshRoomBgs()]);

async function store(req, a, next, { reason, rev, confirm, undoOf = null }) {
  const plan = await previewOf(next);
  if (plan.loses && confirm !== true) throw conflict('Bu değişiklikle bazı odalar bir şey kaybeder. Listeye bakıp onayla.', { code: 'confirm', changes: plan.changes, effects: plan.effects });
  const ip = clientIp(req);
  const id = await tx(async (c) => {
    // One save of this screen at a time, and none of Seviye ayarları's (levels-admin.mjs takes the same lock).
    await c.query("SELECT pg_advisory_xact_lock(hashtext('level_settings:' || 'room'))");
    await c.query('LOCK TABLE live_settings IN SHARE ROW EXCLUSIVE MODE');
    await c.query("SELECT 1 FROM room_bgs WHERE section = 'free' FOR UPDATE");
    await fresh();
    const now = stateNow();
    if (rev !== revOf(now)) throw conflict('Bu ekrandaki bir ayarı az önce başkası değiştirdi; sayfayı yenileyip tekrar dene', { code: 'stale' });
    const todo = changesOf(now, next);

    const lives = [];
    for (const [i, l] of next.levels.entries()) if (l.people !== now.levels[i].people) lives.push({ key: `room_cap_lv${i + 1}`, value: l.people });
    const off = { ...roomDoc().off };
    for (const r of LIVE_RIGHTS) {
      const v = next.opens[r.key];
      off[r.off] = v === null;
      if (v !== null && v !== live()[LIVE_FIELD[r.live]]) lives.push({ key: r.live, value: v });
    }
    if (next.rules.eventMinLevel !== now.rules.eventMinLevel) lives.push({ key: 'event_min_room_level', value: next.rules.eventMinLevel });
    if (next.rules.openWealth !== now.rules.openWealth) lives.push({ key: 'room_open_min_wealth', value: next.rules.openWealth });
    if (lives.length) await writeLiveIn(c, a, lives, reason, ip);

    const doc = checkRoomDoc({ levels: next.levels, opens: next.opens, off, agencyMics: next.rules.agencyMics }, roomDoc());
    if (JSON.stringify(doc) !== JSON.stringify(roomDoc()))
      await c.query(
        `INSERT INTO level_settings (system, doc, updated_by) VALUES ('room', $1, $2)
         ON CONFLICT (system) DO UPDATE SET doc = EXCLUDED.doc, rev = nextval('level_settings_rev'), updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [JSON.stringify(doc), a.id],
      );

    for (const b of freeBgs()) {
      const v = next.opens[`bg:${b.id}`];
      if (v === (b.sale ? b.minLevel : null)) continue;
      await setRow(c, b.id, v === null ? { sale: false } : { sale: true, min_level: v }, a.id);
    }

    const r = await c.query('INSERT INTO room_level_changes (actor, reason, changes, undo_of) VALUES ($1, $2, $3, $4) RETURNING id', [a.id, reason, JSON.stringify(todo), undoOf]);
    const row = Number(r.rows[0].id);
    await c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, NULL, $3, $4)', [
      a.id,
      undoOf ? 'room_levels.undo' : 'room_levels.save',
      JSON.stringify({ id: row, reason, undoOf, changes: todo, ...panelDetail(a) }),
      ip,
    ]);
    return row;
  });
  await fresh();
  const state = stateNow();
  return { ok: true, id, changes: plan.changes, effects: plan.effects, rev: revOf(state), state };
}
const reasonOf = (v) => text(v, 3, 300, 'Neden');
const rowView = (r) => ({ id: Number(r.id), at: r.created_at, by: r.name ?? null, reason: r.reason, changes: r.changes, undoOf: r.undo_of === null ? null : Number(r.undo_of), undone: r.undone });

export const roomLevelsAdminRoutes = {
  async 'GET /api/admin/room-levels'(req) {
    await admin(req);
    const state = stateNow();
    const rooms = Array(ROOM_LEVELS).fill(0);
    const r = await db.query('SELECT u.room_xp FROM rooms r JOIN users u ON u.id = r.owner WHERE r.closed_at IS NULL');
    for (const x of r.rows) rooms[roomLevelOf(x.room_xp, docsNow()) - 1]++;
    return {
      rev: revOf(state),
      state,
      defaults: defaultState(),
      suggested: suggestedState(),
      items: itemsNow(),
      limits: { ...LIMITS, people: [10, 5_000], eventMinLevel: [1, ROOM_LEVELS], openWealth: [0, 50] },
      // Open rooms at each level now, Lv.1 first.
      rooms,
      newLayouts: { since: NEW_LAYOUTS_SINCE, open: newLayoutsOpen() },
    };
  },

  async 'POST /api/admin/room-levels/preview'(req) {
    const a = await admin(req);
    limit(`room-levels-preview:${a.id}`, 60, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    return previewOf(checkState(b.state));
  },

  async 'POST /api/admin/room-levels/save'(req) {
    const a = await admin(req);
    limit(`room-levels:${a.id}`, 30, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    return store(req, a, checkState(b.state), { reason: reasonOf(b.reason), rev: b.rev, confirm: b.confirm });
  },

  async 'GET /api/admin/room-levels/history'(req, url) {
    await admin(req);
    const before = int(Number(url.searchParams.get('before') || Number.MAX_SAFE_INTEGER), 1, Number.MAX_SAFE_INTEGER) ?? Number.MAX_SAFE_INTEGER;
    const r = await db.query(
      `SELECT h.*, u.name, EXISTS (SELECT 1 FROM room_level_changes x WHERE x.undo_of = h.id) AS undone
         FROM room_level_changes h LEFT JOIN users u ON u.id = h.actor WHERE h.id < $1 ORDER BY h.id DESC LIMIT 21`,
      [before],
    );
    const rows = r.rows.slice(0, 20).map(rowView);
    return { rows, next: r.rows.length > 20 ? rows.at(-1).id : null };
  },

  /** Puts back what one save changed (only its own values); one changed again since goes too, and the preview says so. */
  async 'POST /api/admin/room-levels/undo'(req) {
    const a = await admin(req);
    limit(`room-levels:${a.id}`, 30, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    const row = id === null ? null : (await db.query('SELECT * FROM room_level_changes WHERE id = $1', [id])).rows[0];
    if (!row) throw new HttpError(404, 'Kayıt bulunamadı');
    const now = stateNow();
    const next = checkState(withPaths(now, row.changes.map((x) => ({ path: x.path, value: x.before }))));
    if (b.dryRun === true) {
      const plan = await previewOf(next);
      const later = plan.changes.filter((c) => JSON.stringify(row.changes.find((x) => x.path === c.path)?.after) !== JSON.stringify(c.before));
      for (const c of later) plan.effects.push({ tone: 'note', text: `${c.label} sonradan yine değişmişti; o değişiklik de gider` });
      return plan;
    }
    return store(req, a, next, { reason: reasonOf(b.reason), rev: b.rev, confirm: b.confirm, undoOf: id });
  },
};
