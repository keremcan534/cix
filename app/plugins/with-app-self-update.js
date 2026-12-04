// "Güncelleme mevcut" (applied on `expo prebuild`): the side-loaded APK downloads its newer build itself and hands it
// to Android's installer (lib/app-install). Android asks for this permission before an app may open the installer;
// the phone still shows its own "Güncelle" screen, and the first time asks to allow installs from this app.
//
// A store build (EXPO_PUBLIC_DEMO=0, .github/workflows/play.yml) is updated by Google Play only: Play's policy forbids
// an app from Play updating itself any other way, and it rejects REQUEST_INSTALL_PACKAGES unless installing apps is
// the app's core job. So there the permission is blocked (also against a library adding it), and the app checks for
// no update of its own (lib/app-update: no EXPO_PUBLIC_BUILD).
const { AndroidConfig } = require('expo/config-plugins');

const PERMISSION = 'android.permission.REQUEST_INSTALL_PACKAGES';

module.exports = function withAppSelfUpdate(config) {
  if (process.env.EXPO_PUBLIC_DEMO === '0') return AndroidConfig.Permissions.withBlockedPermissions(config, [PERMISSION]);
  return AndroidConfig.Permissions.withPermissions(config, [PERMISSION]);
};
