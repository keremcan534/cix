// modules/similar-recover's screen runs in a process of its own (it opens the app again after an error that ended it).
// Android runs MainApplication there too: it stops before React Native and the modules are set up, which that screen
// doesn't use. A template without the line it goes after stops the build.
const { withMainApplication } = require('expo/config-plugins');

const AFTER = 'super.onCreate()';
const LINE = 'if (expo.modules.similarrecover.Recover.isOwnProcess()) return';

function withEarlyReturn(source) {
  if (source.includes(LINE)) return source;
  if (source.split(AFTER).length !== 2) throw new Error(`with-recover: MainApplication içinde "${AFTER}" bulunamadı`);
  return source.replace(AFTER, `${AFTER}\n    ${LINE}`);
}

module.exports = function withRecover(config) {
  return withMainApplication(config, (cfg) => {
    cfg.modResults.contents = withEarlyReturn(cfg.modResults.contents);
    return cfg;
  });
};
module.exports.withEarlyReturn = withEarlyReturn;
