// The room's Live Activity (iPhone): Dynamic Island and the lock screen show the open room while the app is away
// (lib/room-bubble; the Android bubble's counterpart, owners Dec 2026). Built by @bacons/apple-targets at prebuild.
// The extension is signed with its own bundle id (com.similarclub.app.roomactivity) and provisioning profile.
/** @type {import('@bacons/apple-targets/app.plugin').Config} */
module.exports = {
  type: 'widget',
  name: 'RoomActivity',
  displayName: 'Similar Club',
  bundleIdentifier: '.roomactivity',
  deploymentTarget: '16.4',
  frameworks: ['SwiftUI', 'WidgetKit', 'ActivityKit', 'AppIntents'],
  colors: {
    $accent: '#FF4FA3',
    $widgetBackground: '#010E29',
  },
};
