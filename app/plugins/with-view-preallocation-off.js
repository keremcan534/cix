// Android only: React Native makes no view ahead of time (applied on `expo prebuild`). With it on, a view shown and flattened
// again before the next frame stays written down as made, its next creation is skipped and Android drops the whole app
// (docs/CIZIM_HATASI.md). React Native fixed it after 0.88 (its pull request 60019); tests/view-preallocation.test.ts says when
// this can go. The switches are React Native's own stable ones but for this one. A template without the line it goes after stops
// the build.
const { withMainApplication } = require('expo/config-plugins');

const AFTER = 'loadReactNative(this)';
const FLAGS = 'com.facebook.react.internal.featureflags';
const LINES = `
    ${FLAGS}.ReactNativeFeatureFlags.dangerouslyForceOverride(
      object : ${FLAGS}.ReactNativeNewArchitectureFeatureFlagsDefaults() {
        override fun disableViewPreallocationAndroid(): Boolean = true
      }
    )`;

function withoutPreallocation(source) {
  if (source.includes(LINES)) return source;
  if (source.split(AFTER).length !== 2) throw new Error(`with-view-preallocation-off: MainApplication içinde "${AFTER}" bulunamadı`);
  return source.replace(AFTER, `${AFTER}${LINES}`);
}

module.exports = function withViewPreallocationOff(config) {
  return withMainApplication(config, (cfg) => {
    cfg.modResults.contents = withoutPreallocation(cfg.modResults.contents);
    return cfg;
  });
};
module.exports.withoutPreallocation = withoutPreallocation;
