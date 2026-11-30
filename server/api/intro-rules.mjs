// Açılış ekranı (intro-screens.mjs): the pure checks of an uploaded poster (no database, no core.mjs), so the tests
// read them without starting the API.

/** The app's own pictures (app/assets/acilis/*; the panel has copies for its previews). */
export const READY_ART = ['cok-yakinda', 'sahne'];

/** A JPEG's size from its frame header (SOF0–SOF15 but DHT, JPG and DAC), else null. */
export function jpegSize(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let p = 2; p + 9 < b.length; ) {
    if (b[p] !== 0xff) return null;
    const m = b[p + 1];
    if (m === 0xff) {
      p += 1;
      continue;
    }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      p += 2;
      continue;
    }
    const len = b.readUInt16BE(p + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: b.readUInt16BE(p + 7), height: b.readUInt16BE(p + 5) };
    if (m === 0xda) return null;
    p += 2 + len;
  }
  return null;
}

/**
 * The poster's shape, from its bytes: a tall picture for a phone screen, at least 540 px wide, between 3:5 and 9:22
 * (most phones are 9:16 to 9:21; the app fills the screen and cuts what is over). Null when it is fine, else the refusal.
 */
export function posterError(size) {
  if (!size || !size.width || !size.height) return 'Görsel JPEG, PNG ya da WebP olmalı';
  const { width, height } = size;
  if (width < 540) return `Görsel en az 540 piksel genişlikte olmalı (bu ${width})`;
  if (width > 4096 || height > 8192) return 'Görsel çok büyük: en çok 4096 × 8192 piksel';
  const r = height / width;
  if (r < 1.6 || r > 2.45) return `Görsel dikey olmalı (telefon ekranı gibi, ör. 1080 × 1920); bu ${width} × ${height}`;
  return null;
}
