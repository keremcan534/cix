// Short videos and GIFs for the Rütbe animated pictures' tests (anim-media.mjs), made here with ffmpeg; a machine
// without it skips those tests (hasFfmpeg).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FFMPEG = process.env.FFMPEG || 'ffmpeg';
export const hasFfmpeg = (() => {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-encoders'], { encoding: 'utf8', windowsHide: true });
  return r.status === 0 && r.stdout.includes('libwebp_anim') && spawnSync(process.env.FFPROBE || 'ffprobe', ['-version'], { windowsHide: true }).status === 0;
})();

/** ffmpeg's test picture as a file: `ext` mp4 (H.264), gif or webm; `seconds` long, `w` × `h`; `frames`: 1 for a still GIF. */
export function clip({ ext = 'mp4', seconds = 7, w = 640, h = 480, frames } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anim-src-'));
  const file = path.join(dir, `src.${ext}`);
  const codec = ext === 'mp4' ? ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'] : ext === 'webm' ? ['-c:v', 'libvpx', '-b:v', '300k'] : [];
  const r = spawnSync(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${w}x${h}:rate=10:duration=${seconds}`, ...(frames ? ['-frames:v', String(frames)] : []), ...codec, file], { windowsHide: true });
  if (r.status !== 0) throw new Error(`ffmpeg test clip: ${r.stderr}`);
  const body = fs.readFileSync(file);
  fs.rmSync(dir, { recursive: true, force: true });
  return body;
}
export const TYPE = { mp4: 'video/mp4', gif: 'image/gif', webm: 'video/webm' };
