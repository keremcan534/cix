// Release-build settings the Expo template doesn't cover (applied on `expo prebuild`).
// - R8 keep rules: LiveKit's bundled WebRTC loads livekit.org.jni_zero / livekit.org.webrtc
//   classes from native code, so R8 must not strip or rename them (it failed with
//   "Missing class livekit.org.jni_zero.JniZeroJni"). The AI denoise (modules/similar-denoise)
//   reaches LiveKit's audio processing by reflection, and the beauty filter (modules/similar-beauty) the
//   WebRTC library's video effects: kept too. So is WebRTCModuleOptions, through which "Ham mikrofon", DJ modu, the mic
//   let go for other apps and the mic start guard (modules/similar-denoise, similar-dj-input, similar-room-service)
//   reach the voice engine's audio device: without it R8 renamed its field, and all four did nothing in a release
//   build until Dec 2026. AudioSwitchManager holds the audio switch a call sets its output on (modules/similar-call-audio),
//   read by its field's name. The last two are the fields of TikTok's SDK that modules/similar-ad-measure shuts by
//   name. tests/release-names.test.ts fails when a class looked up by name has no rule here.
// - More Gradle memory: the release build ran out of JVM metaspace on CI.
const { withDangerousMod, withGradleProperties } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MARKER = '# with-android-release-build';
const RULES = `
${MARKER}
-keep class livekit.org.webrtc.** { *; }
-keep class livekit.org.jni_zero.** { *; }
-dontwarn livekit.org.jni_zero.**
-dontwarn livekit.org.webrtc.**
-keep class io.sentry.** { *; }
-dontwarn io.sentry.**
-keep class com.livekit.reactnative.LiveKitReactNative { *; }
-keep class com.livekit.reactnative.audio.processing.** { *; }
-keep class com.livekit.reactnative.audio.AudioSwitchManager { *; }
-keep class expo.modules.similardenoise.** { *; }
-keep class expo.modules.similarbeauty.** { *; }
-keep class com.oney.WebRTCModule.videoEffects.** { *; }
-keep class com.oney.WebRTCModule.WebRTCModuleOptions { *; }
-keep class com.oney.WebRTCModule.WebRTCModule { *; }
-keepclassmembers class com.tiktok.TikTokBusinessSdk { java.util.concurrent.atomic.AtomicBoolean networkSwitch; }
-keepclassmembers class com.tiktok.iap.TTInAppPurchaseWrapper { com.tiktok.iap.billing.client.IBillingProxy sBillingProxy; }
`;

const JVM_ARGS = '-Xmx4096m -XX:MaxMetaspaceSize=1024m';

module.exports = function withAndroidReleaseBuild(config) {
  config = withGradleProperties(config, (cfg) => {
    const props = cfg.modResults.filter(
      (p) => !(p.type === 'property' && p.key === 'org.gradle.jvmargs'),
    );
    props.push({ type: 'property', key: 'org.gradle.jvmargs', value: JVM_ARGS });
    cfg.modResults = props;
    return cfg;
  });
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const file = path.join(cfg.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      if (!current.includes(MARKER)) fs.writeFileSync(file, current + RULES);
      return cfg;
    },
  ]);
};
