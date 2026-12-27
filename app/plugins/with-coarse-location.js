// Yakındakiler needs only the approximate place (docs/YAKINDAKILER.md). expo-location's own manifest asks for the precise
// one too and brings two background location services: all three are taken out of the merged manifest, so the phone asks
// only about the approximate place and the app has no way to read it in the background. After the expo-location plugin.
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const SERVICES = ['expo.modules.location.services.LocationTaskService', 'expo.modules.location.next.locationForegroundService.LocationForegroundService'];

module.exports = function withCoarseLocation(config) {
  config = AndroidConfig.Permissions.withBlockedPermissions(config, ['android.permission.ACCESS_FINE_LOCATION', 'android.permission.ACCESS_BACKGROUND_LOCATION', 'android.permission.FOREGROUND_SERVICE_LOCATION']);
  return withAndroidManifest(config, (c) => {
    c.modResults.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.service = (app.service ?? []).filter((s) => !SERVICES.includes(s.$['android:name']));
    for (const name of SERVICES) app.service.push({ $: { 'android:name': name, 'tools:node': 'remove' } });
    return c;
  });
};
