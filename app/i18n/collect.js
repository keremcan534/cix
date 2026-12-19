// Reads all of src/ and tells which words people see: `node i18n/collect.js` lists what the dictionary lacks and what it
// no longer needs (tests/i18n.test.ts runs the same), `--json` prints every word with where it is.
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');

const plugin = require('./plugin');
const { looksLikeWords } = require('./text');

const SRC = path.join(__dirname, '..', 'src');
const read = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, name), 'utf8'));

function files(dir = SRC) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : /\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts') ? [p] : [];
  });
}

/** Every string by key: { roles, at: ['file:line'] }. */
function collect() {
  const not = read('not-text.json');
  const skip = new Set(not.files);
  const seen = new Map();
  const found = (key, role, node, file) => {
    const e = seen.get(key) ?? { roles: new Set(), at: [] };
    e.roles.add(role);
    e.at.push(`${file}:${node.loc?.start.line ?? 0}`);
    seen.set(key, e);
  };
  for (const f of files()) {
    babel.transformSync(fs.readFileSync(f, 'utf8'), {
      filename: f,
      babelrc: false,
      configFile: false,
      code: false,
      parserOpts: { plugins: f.endsWith('x') ? ['typescript', 'jsx'] : ['typescript'] },
      plugins: [[plugin, { words: new Set(), same: {}, skip, found }]],
    });
  }
  const notText = new Set(not.words);
  const same = [];
  const words = [];
  for (const [key, e] of seen) {
    const roles = [...e.roles];
    const shown = roles.includes('shown');
    const value = roles.includes('value');
    if (!looksLikeWords(key, shown ? 'shown' : 'value') || notText.has(key)) continue;
    // What the source keeps in Turkish (raw) is read somewhere through `shown`, and stays Turkish where it is a value.
    const kept = e.roles.has('same') || e.roles.has('raw');
    if (kept) same.push(key);
    if (shown || value || kept) words.push(key);
  }
  // Words of the files left out that are drawn through `shown` (the interests of data/mock).
  for (const key of not.more) {
    if (!seen.has(key)) seen.set(key, { roles: new Set(['raw']), at: ['i18n/not-text.json:1'] });
    if (!words.includes(key)) words.push(key);
  }
  return { seen, words: words.sort(), same: same.sort() };
}

module.exports = { collect, read };

if (require.main === module) {
  const { seen, words } = collect();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(words.map((k) => ({ k, at: [...new Set(seen.get(k).at)], roles: [...seen.get(k).roles] }))));
  } else {
    const en = read('en.json');
    const missing = words.filter((k) => !Object.hasOwn(en, k) && !Object.keys(en).some((x) => x.startsWith(`${k}@@`)));
    const stale = Object.keys(en).filter((k) => !seen.has(k.split('@@')[0]));
    console.log(`${words.length} kelime, ${missing.length} eksik, ${stale.length} fazla`);
    for (const k of missing) console.log(`+ ${JSON.stringify(k)}  ${seen.get(k).at[0]}`);
    for (const k of stale) console.log(`- ${JSON.stringify(k)}`);
  }
}
