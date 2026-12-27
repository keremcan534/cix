// Oda roketi's launch videos (room-rocket.mjs, docs/ODA_ROKETI.md): the panel's, one a level, made as a gift's are
// (custom-gifts.mjs). A module of their own with few imports, so catalog-version.mjs can add their `rev` to
// /api/config's `v` without loading the rocket (features.mjs loads on its own).
import { db } from './core.mjs';
import { addVideoTable, videoNoteOf } from './custom-gifts.mjs';
import { FX_PATH } from './fx.mjs';
import { keyOf, sendFile } from './media.mjs';

let videos = { rev: 0, rows: new Map() };
/** Reads the five rows again. */
export async function refreshRocketVideos(q = db) {
  const r = await q.query('SELECT * FROM room_rocket_videos');
  videos = { rev: r.rows.reduce((m, x) => Math.max(m, Number(x.rev)), 0), rows: new Map(r.rows.map((x) => [x.id, x])) };
}
addVideoTable({ table: 'room_rocket_videos', rev: 'room_rocket_video_rev', what: 'rocket', refresh: () => refreshRocketVideos() });
/** Added to the catalog's `v`: a new video makes the phones read the catalog again. */
export const rocketVideosRev = () => videos.rev;
/** The catalog's `fx` rows: an older app's filter refuses the /r/ address, so it never downloads one. */
export const rocketFx = () =>
  [...videos.rows.values()].filter((x) => x.video_url).map((x) => ({ kind: 'entry', id: x.id, url: `${FX_PATH}r/${x.id}.mp4?v=${x.video_v}`, bytes: Number(x.video_bytes), ms: Number(x.video_ms ?? 0) }));
/** GET or HEAD /api/fx/r/rocket-<level>.mp4. */
export async function sendRocketFx(req, res, name) {
  const m = /^(rocket-[1-5])\.mp4$/.exec(name);
  const key = m && videos.rows.get(m[1])?.video_url ? keyOf(videos.rows.get(m[1]).video_url) : null;
  if (!key) return void res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('Bulunamadı');
  await sendFile(req, res, key);
}
/** The five levels as the panel shows them. */
export const videosView = () =>
  [1, 2, 3, 4, 5].map((level) => {
    const x = videos.rows.get(`rocket-${level}`);
    return {
      level,
      video: x?.video_url ? { url: `${FX_PATH}r/${x.id}.mp4?v=${x.video_v}`, bytes: Number(x.video_bytes), ms: Number(x.video_ms ?? 0) } : null,
      videoNote: videoNoteOf(x),
      job: x?.job_status ? { status: x.job_status, error: x.job_error ?? null } : null,
    };
  });
