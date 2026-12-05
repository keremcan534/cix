// Google sign-in on the iPhone (applied on `expo prebuild`): Google's iOS SDK returns to the app through a URL
// scheme, the iOS client id reversed (com.googleusercontent.apps.<id>). The id is per Google Cloud project, so it
// comes from the build's EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID (the same value the app reads in lib/google-sign-in)
// rather than from app.json; without it nothing is added and the iPhone build has no Google button. Android is
// untouched (its sign-in needs no URL scheme).
const withGoogleSignIn = require('@react-native-google-signin/google-signin/app.plugin.js').default;

const SUFFIX = '.apps.googleusercontent.com';

/** "123-abc.apps.googleusercontent.com" → "com.googleusercontent.apps.123-abc"; null for anything else. */
function iosUrlScheme(clientId) {
  const id = String(clientId ?? '').trim();
  if (!id.endsWith(SUFFIX)) return null;
  const head = id.slice(0, -SUFFIX.length);
  return /^[A-Za-z0-9-]+$/.test(head) ? `com.googleusercontent.apps.${head}` : null;
}

module.exports = function withGoogleIos(config) {
  const raw = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  const scheme = iosUrlScheme(raw);
  if (!scheme) {
    if (String(raw ?? '').trim()) console.warn('EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is not an iOS client id (…apps.googleusercontent.com): left out');
    return config;
  }
  return withGoogleSignIn(config, { iosUrlScheme: scheme });
};
module.exports.iosUrlScheme = iosUrlScheme;
