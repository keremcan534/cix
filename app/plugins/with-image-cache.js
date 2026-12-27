// More room for pictures on the phone (applied on `expo prebuild`): gift icons, frames and photos stay on it instead of
// being fetched again. Android: modules/similar-image-cache at the head of MainApplication's package list, beside
// with-safe-text-input's. iPhone: React Native's pictures go through the system's shared URL cache, which is small
// unless the app says otherwise; it must be set before anything is loaded, so first thing at the start. A template
// without the line it goes after stops the build: silently left out, the pictures would be fetched again and again.
const { withAppDelegate, withMainApplication } = require('expo/config-plugins');

const LIST = 'PackageList(this).packages.apply {';
const LINE = 'add(0, expo.modules.similarimagecache.ImageCachePackage())';
const START = 'let delegate = ReactNativeDelegate()';
const CACHE = 'URLCache.shared = URLCache(memoryCapacity: 20 * 1024 * 1024, diskCapacity: 300 * 1024 * 1024)';

function withPackage(source) {
  if (source.includes(LINE)) return source;
  if (source.split(LIST).length !== 2) throw new Error(`with-image-cache: MainApplication içinde "${LIST}" bulunamadı`);
  return source.replace(LIST, `${LIST}\n          ${LINE}`);
}

function withUrlCache(source) {
  if (source.includes(CACHE)) return source;
  if (source.split(START).length !== 2) throw new Error(`with-image-cache: AppDelegate içinde "${START}" bulunamadı`);
  return source.replace(START, `${CACHE}\n    ${START}`);
}

module.exports = function withImageCache(config) {
  const android = withMainApplication(config, (cfg) => {
    cfg.modResults.contents = withPackage(cfg.modResults.contents);
    return cfg;
  });
  return withAppDelegate(android, (cfg) => {
    cfg.modResults.contents = withUrlCache(cfg.modResults.contents);
    return cfg;
  });
};
module.exports.withPackage = withPackage;
module.exports.withUrlCache = withUrlCache;
