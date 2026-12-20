// Writes same.json: the words the program compares ('Kadın' === gender, a tab's name…), each with the files where it is
// a value of the program and must stay in Turkish. Elsewhere the same word is only read and is translated; where such a
// value is drawn, the screen asks for its words with `shown(value)` (lib/i18n). Run: `npm run i18n:same`.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const { collect, read } = require('./collect');

const ROOT = path.join(__dirname, '..');
const K = ts.SyntaxKind;

function build() {
  const same = new Set(collect().same);
  const skip = new Set(read('not-text.json').files);
  const cfg = ts.getParsedCommandLineOfConfigFile(path.join(ROOT, 'tsconfig.json'), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic() {} });
  const prog = ts.createProgram(cfg.fileNames, cfg.options);
  const types = prog.getTypeChecker();
  const out = Object.fromEntries([...same].map((w) => [w, new Set()]));
  for (const s of prog.getSourceFiles()) {
    const file = s.fileName.split('/app/src/')[1];
    if (!file || s.fileName.includes('node_modules') || skip.has(file)) continue;
    const visit = (n) => {
      if (ts.isStringLiteralLike(n) && same.has(n.text.trim())) {
        const p = n.parent;
        const apart = p.kind === K.LiteralType || (ts.isPropertyAssignment(p) && p.name === n) || ts.isBinaryExpression(p) || ts.isCaseClause(p) || ts.isJsxAttribute(p);
        if (!apart) {
          const want = types.getContextualType(n);
          const plain = want && !(want.isUnion() ? want.types : [want]).some((x) => x.isStringLiteral());
          if (!plain) out[n.text.trim()].add(file);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(s);
  }
  return Object.fromEntries(Object.entries(out).map(([w, f]) => [w, [...f].sort()]));
}

module.exports = { build };

if (require.main === module) fs.writeFileSync(path.join(__dirname, 'same.json'), `${JSON.stringify(build(), null, 1)}\n`);
