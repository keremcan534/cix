// A bigger Java heap for the app (applied on `expo prebuild`): rooms with gift videos, animated frames, Skia effects
// and the games hold many bitmaps at once, and on 3–4 GB phones the default heap (often 192–256 MB) ran out
// (Play vitals 1.2.1: OutOfMemoryError in many places, and ANRs from the garbage collector working flat out just
// before). largeHeap lets Android give the app its larger limit (often 512 MB); it does not fix a leak, only the room.
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withLargeHeap(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (app) app.$['android:largeHeap'] = 'true';
    return cfg;
  });
};
