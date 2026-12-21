// No broad photo/video read permission (applied on `expo prebuild`, every build). Google Play allows
// READ_MEDIA_IMAGES / READ_MEDIA_VIDEO only for apps whose core job needs the whole gallery; a social app must use the
// system photo picker, which needs no permission. Ours already does: every picture is chosen through
// expo-image-picker's launchImageLibraryAsync (the Android photo picker). The permission came in only from
// expo-screen-capture (screenshot listener on Android 13), and the app uses that module just to block screen capture
// in rooms (FLAG_SECURE, no permission). Blocked so no library can add it back (1 Dec 2026: Play Console asked for a
// photo/video permission declaration on the first store build). expo-media-library (Kütüphanem's song list, 21 Dec
// 2026) is set in app.json to add only READ_MEDIA_AUDIO, which Play allows without a declaration; its partial-photo
// permission (READ_MEDIA_VISUAL_USER_SELECTED) is blocked here too.
const { AndroidConfig } = require('expo/config-plugins');

module.exports = function withNoMediaRead(config) {
  return AndroidConfig.Permissions.withBlockedPermissions(config, [
    'android.permission.READ_MEDIA_IMAGES',
    'android.permission.READ_MEDIA_VIDEO',
    'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
  ]);
};
