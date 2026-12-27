// Reklam ölçümü (modules/similar-ad-measure, docs/REKLAM_OLCUMU.md). TikTok's SDK brings the advertising ID permission
// (AD_ID) into the manifest. A build without TikTok's key (TIKTOK_APP_SECRET) measures nothing, so the permission is taken
// out of it and what Play Console says about the advertising ID stays true. The value of the key is never read further.
const { AndroidConfig } = require('expo/config-plugins');

module.exports = function withAdMeasure(config) {
  if ((process.env.TIKTOK_APP_SECRET ?? '').trim()) return config;
  return AndroidConfig.Permissions.withBlockedPermissions(config, ['com.google.android.gms.permission.AD_ID']);
};
