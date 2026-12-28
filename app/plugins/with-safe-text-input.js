// The app's text and text input in front of React Native's (applied on `expo prebuild`): modules/similar-text-input,
// whose field doesn't close the app when Shift comes on with a finger already on it, and whose text never hides a
// line's last word for want of a pixel. React Native takes a view's manager from the first package that has its name,
// so ours is added at the head of MainApplication's list; autolinking adds only behind React Native's own. A template
// without that list stops the build: silently left out, both faults would be back.
const { withMainApplication } = require('expo/config-plugins');

const LIST = 'PackageList(this).packages.apply {';
const LINE = 'add(0, expo.modules.similartextinput.SafeTextInputPackage())';

function withPackage(source) {
  if (source.includes(LINE)) return source;
  if (source.split(LIST).length !== 2) throw new Error(`with-safe-text-input: MainApplication içinde "${LIST}" bulunamadı`);
  return source.replace(LIST, `${LIST}\n          ${LINE}`);
}

module.exports = function withSafeTextInput(config) {
  return withMainApplication(config, (cfg) => {
    cfg.modResults.contents = withPackage(cfg.modResults.contents);
    return cfg;
  });
};
module.exports.withPackage = withPackage;
