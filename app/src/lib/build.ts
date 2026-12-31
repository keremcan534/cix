// Build flavour. A demo build (local runs, the web check) keeps every shortcut: demo sign-in, test coins, data reset,
// the server/test screens and the admin links in the "Ben" menu. The builds real people install, the store's and the
// APK on similarclub.online/huawei (preview.yml), set EXPO_PUBLIC_DEMO=0, which hides those entry points.
//
// This only hides the shortcuts. Admin rights must still be checked on the server before launch.
export const IS_DEMO = process.env.EXPO_PUBLIC_DEMO !== '0';
