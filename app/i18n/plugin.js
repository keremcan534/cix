// Puts the app's words through the dictionary when the app is built (babel.config.js). The source stays in plain
// Turkish: `<Text>Odadan çık</Text>` is built as `<Text>{_t('Odadan çık')}</Text>`, and lib/i18n gives the words of the
// phone's language. Only words that are in the dictionary (./en.json, ./az.json) are touched, so a string nobody
// translated yet stays as it is, in Turkish. docs/DIL.md.
const path = require('node:path');

const { BARE, jsxText, trimmed, wordsOf, roleOf, sentenceOf, fragmentOf } = require('./text');

const RUNTIME = { t: '@/lib/i18n', tx: '@/lib/i18n-jsx' };
const ROOT = path.join(__dirname, '..', 'src').replace(/\\/g, '/');

/** The file's path under src/, with forward slashes; null for a file that isn't the app's own source. */
function ownFile(filename) {
  const f = (filename ?? '').replace(/\\/g, '/');
  const i = f.toLowerCase().indexOf(`${ROOT.toLowerCase()}/`);
  return i === 0 ? f.slice(ROOT.length + 1) : null;
}

/**
 * Options, for the collector and the tests: `words` (the keys to replace), `same` (words the program compares, with the files
 * where they stay as they are, ./same.js),
 * `found(key, role, node)` is told of every string seen.
 */
module.exports = function plugin({ types: t }, options = {}) {
  const words = options.words ?? new Set(Object.keys(require('./en.json')));
  const same = options.same ?? require('./same.json');
  const skip = options.skip ?? new Set(require('./not-text.json').files);
  const found = options.found;

  /** The key as this file knows it: "Açık@@app/ayarlar.tsx" when the word means something else here. */
  const keyIn = (key, file) => (words.has(`${key}@@${file}`) ? `${key}@@${file}` : words.has(key) ? key : null);

  return {
    name: 'similar-club-words',
    visitor: {
      Program: {
        // All of it on the way in, before any other plugin changes the code.
        enter(program, state) {
          const file = ownFile(state.filename);
          if (!file || file.startsWith('lib/i18n') || skip.has(file)) return;
          const ids = {};
          // A new node each time: Babel's own module step renames each place it is used in once.
          const helper = (name) => t.cloneNode((ids[name] ??= program.scope.generateUidIdentifier(name)));
          /** lead + _t(key, ...args) + trail */
          const call = (fn, text, args) => {
            const { lead, key, trail } = trimmed(text);
            const k = keyIn(key, file);
            if (!k) return null;
            let e = t.callExpression(helper(fn), [t.stringLiteral(k), ...args]);
            if (lead) e = t.binaryExpression('+', t.stringLiteral(lead), e);
            if (trail) e = t.binaryExpression('+', e, t.stringLiteral(trail));
            return e;
          };
          // Elements whose children are one sentence, as they were written (a translated child looks like a hole).
          const joined = new WeakSet();
          program.traverse({
            'JSXElement|JSXFragment'(p) {
              const s = sentenceOf(p.node);
              if (!s) return;
              joined.add(p.node);
              const { lead, key, trail } = trimmed(s.text);
              found?.(key, 'shown', p.node, file);
              const k = keyIn(key, file);
              if (!k) return;
              const e = t.callExpression(helper('tx'), [t.stringLiteral(k), ...s.args]);
              p.node.children = [lead && t.jsxExpressionContainer(t.stringLiteral(lead)), t.jsxExpressionContainer(e), trail && t.jsxExpressionContainer(t.stringLiteral(trail))].filter(Boolean);
              p.requeue();
            },
            JSXText(p) {
              // Part of a sentence: told of above, with its holes.
              if (joined.has(p.parent)) return;
              const text = jsxText(p.node.value);
              const { key } = trimmed(text);
              if (!key) return;
              found?.(key, 'shown', p.node, file);
              const e = call('t', text, []);
              if (e) p.replaceWith(t.jsxExpressionContainer(e));
            },
            'StringLiteral|TemplateLiteral'(p) {
              // Its own calls' keys.
              if (p.parentPath.isCallExpression() && p.key === 0 && t.isIdentifier(p.parent.callee) && Object.values(ids).some((id) => id.name === p.parent.callee.name)) return;
              if (p.parentPath.isBinaryExpression() && !p.node.loc) return;
              const w = wordsOf(p.node);
              const { key } = trimmed(w.text);
              if (!key) return;
              const role = roleOf(p);
              if (BARE.test(key) && !fragmentOf(p, w.text)) return;
              found?.(key, role, p.node, file);
              if (role === 'same' || role === 'code' || role === 'raw') return;
              // A word the program also compares is only translated where it is surely read (lib/i18n `shown` does the rest).
              if (role === 'value' && Object.hasOwn(same, key) && same[key].includes(file)) return;
              const e = call('t', w.text, w.args);
              if (!e) return;
              if (p.parentPath.isJSXAttribute()) p.replaceWith(t.jsxExpressionContainer(e));
              else p.replaceWith(e);
            },
          });
          for (const [name, id] of Object.entries(ids)) program.unshiftContainer('body', t.importDeclaration([t.importSpecifier(id, t.identifier(name))], t.stringLiteral(RUNTIME[name])));
        },
      },
    },
  };
};
