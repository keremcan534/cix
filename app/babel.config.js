// The Expo preset as it comes, and before it the app's own step: the words people read go through the dictionary of the
// phone's language (i18n/plugin.js, docs/DIL.md).
module.exports = (api) => {
  api.cache(true);
  return { presets: [require.resolve('babel-preset-expo', { paths: [require.resolve('expo/package.json')] })], plugins: ['./i18n/plugin'] };
};
