// Which sign-in ways the login screen may show together.
//
// App Store guideline 4.8 refuses an app that offers Google sign-in without Sign in with Apple. It binds what the App
// Store reviews: the App Store build (eas.json production sets EXPO_PUBLIC_IOS_APP_STORE=1) shows Google on the iPhone
// only beside Apple. The iPhone build installed outside the store (.github/workflows/ios.yml, signed with a rented
// certificate) can't use Sign in with Apple at all (only the team that owns the App ID can), so the server switches
// Apple off for it (APPLE_CLIENT_IDS empty) and Google shows alone (owners, 13 Dec 2026).

/** True when this build may show Google only beside Apple: the App Store build on the iPhone. */
export const googleNeedsApple = (os: string, appStore: string | undefined = process.env.EXPO_PUBLIC_IOS_APP_STORE): boolean =>
  os === 'ios' && appStore === '1';
