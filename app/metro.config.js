// Expo's own settings. What a file is built into also depends on the dictionary's keys (i18n/plugin.js), so those are in
// the cache's name: a word added to the dictionary is put in its place without clearing anything.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const hash = createHash('sha256');
for (const f of ['en.json', 'same.json', 'not-text.json', 'plugin.js', 'text.js']) hash.update(readFileSync(path.join(__dirname, 'i18n', f)));
config.cacheVersion = `${config.cacheVersion ?? ''}:${hash.digest('hex').slice(0, 16)}`;

module.exports = config;
