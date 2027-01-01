// The picture of a 1v1 video call, the pure part (docs/ARAMA_KALITESI.md; tests/call-quality.test.ts): what each choice
// asks of the camera and sends, and how a WebRTC report is read into one line. The choice itself is lib/call-quality.

/** `std`: 720p, everyone's. `hd`: 1080p, only by the person's own choice. */
export type CallQuality = 'std' | 'hd';
export type CamLayer = { width: number; height: number; kbps: number; fps: number };

/**
 * Each quality goes out as three pictures; the server sends the other phone the best one its connection carries, and a
 * weak uplink drops the big one first. Measured on the project's own voice server (docs/ARAMA_KALITESI.md):
 * - `std` keeps LiveKit's own small ones; only the top went from 1700 to 2500 kbps.
 * - `hd` falls to 540p, not 360p: a sharper middle costs little beside a 1080p top.
 */
export const CAMERA: Record<CallQuality, CamLayer & { layers: CamLayer[] }> = {
  std: { width: 1280, height: 720, fps: 30, kbps: 2500, layers: [{ width: 320, height: 180, kbps: 160, fps: 20 }, { width: 640, height: 360, kbps: 450, fps: 20 }] },
  hd: { width: 1920, height: 1080, fps: 30, kbps: 4000, layers: [{ width: 320, height: 180, kbps: 160, fps: 20 }, { width: 960, height: 540, kbps: 900, fps: 25 }] },
};

export const parseQuality = (raw: string | null): CallQuality => (raw === 'hd' ? 'hd' : 'std');
/** Düşük veri modu holds the choice back without forgetting it. */
export const qualityNow = (chosen: CallQuality, lowData: boolean): CallQuality => (lowData ? 'std' : chosen);

type Size = { width?: number; height?: number };
const short = (s: Size) => (s.width && s.height ? Math.min(s.width, s.height) : null);
/** Whether the camera opened at 1080p; one that doesn't say its size is believed. */
export const cameraGaveHd = (s: Size) => (short(s) ?? CAMERA.hd.height) >= CAMERA.hd.height;

/** One side's picture now. `p`: its short side (720 for 720p); `limit`: what holds it back; `tech`: codec and coder. */
export type Reading = { p: number | null; fps: number | null; kbps: number | null; limit: 'net' | 'phone' | null; tech: string };
/** The byte count of the last read: the speed is the growth since. */
export type Mark = { bytes: number; at: number };
type Stat = Record<string, unknown> & { type?: string };

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
function read(stats: Iterable<Stat>, kind: 'outbound-rtp' | 'inbound-rtp', bytesKey: string, coder: string, was: Mark | null): { reading: Reading; mark: Mark | null } {
  const all = [...stats];
  const rows = all.filter((s) => s.type === kind);
  if (!rows.length) return { reading: { p: null, fps: null, kbps: null, limit: null, tech: '' }, mark: null };
  const size = (s: Stat) => short({ width: num(s.frameWidth) ?? 0, height: num(s.frameHeight) ?? 0 }) ?? 0;
  // A picture the connection stopped keeps its last size in the report: only those that move count.
  const top = rows.filter((s) => (num(s.framesPerSecond) ?? 0) > 0).sort((a, b) => size(b) - size(a))[0];
  const mark = { bytes: rows.reduce((n, s) => n + (num(s[bytesKey]) ?? 0), 0), at: num(rows[0].timestamp) ?? 0 };
  const grew = was && mark.at > was.at && mark.bytes >= was.bytes;
  const held = (why: string) => rows.some((s) => s.qualityLimitationReason === why);
  const any = top ?? rows[0];
  const codec = all.find((s) => s.type === 'codec' && s.id === any.codecId)?.mimeType;
  return {
    reading: {
      p: top ? size(top) || null : null,
      fps: top ? Math.round(num(top.framesPerSecond) ?? 0) : null,
      kbps: grew ? Math.round(((mark.bytes - was.bytes) * 8) / (mark.at - was.at)) : null,
      limit: held('cpu') ? 'phone' : held('bandwidth') ? 'net' : null,
      tech: [typeof codec === 'string' ? codec.replace(/^video\//, '') : '', typeof any[coder] === 'string' ? any[coder] : ''].filter(Boolean).join(' · '),
    },
    mark,
  };
}
export const readSent = (stats: Iterable<Stat>, was: Mark | null) => read(stats, 'outbound-rtp', 'bytesSent', 'encoderImplementation', was);
export const readGot = (stats: Iterable<Stat>, was: Mark | null) => read(stats, 'inbound-rtp', 'bytesReceived', 'decoderImplementation', was);
