// Reads the server's code (server/api) for the sentences it sends to phones: refusals, notices, pushes and labels. The
// server puts them in the phone's language with its own dictionary (server/api/i18n/{en,az}.json, server/api/i18n.mjs);
// tests/i18n.test.ts checks that none is missing. The check lives here because the server's own packages have no parser.
// `node i18n/collect-server.js` lists what is missing and what is no longer needed.
const fs = require('node:fs');
const path = require('node:path');
const { parse } = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const { TURKISH, trimmed, wordsOf } = require('./text');

const API = path.join(__dirname, '..', '..', 'server', 'api');
/** What only the owners' panel, the staff's pages, the website or the server's own log shows: left in Turkish. */
const STAFF = /^(admin|device-marks|ad-cohort.*|ad-buyers|google-ads|install-source.*|coin-economy.*|rival-apps|crew|agency-analysis.*|payday.*|dm-right|free-coins|didit-cost|sms-cost|lucky-report|agency-admin|agency-ops|alerts|auto-words|auto-chat-rules|bond-admin|family-admin|finance.*|game-provider.*|gifts-admin|levels-admin|live-registry|live-settings|lucky-live-rules|money-check|money-math|panel|reset-data|role-gifts|server-load.*|shop-plan-rules|smoke-test|support-ai.*|test-admin|web-store.*|win-news-rules|rank-privileges-admin|coins-bank-pay|contact-filter|spam-filter|city-coords|link-fetch|verify-browser|custom-gifts|anim-media|intro-rules|intro-screens|banners|calendar|calendar-rules|birthday-rules|art|thumbs|rank-gift-seed|my-data-tables|payments|shop-items|emoji|stickers|fx|room-rank-rules|agency-level-rules|dance-rules|global-gift-rules|payoneer-api|bond-looks|room-rocket-rules|room-bgs|room-level-rules|room-level-check|room-levels-admin|rank-catalog|alerts|orbit|lucky-art|anim-waves|rank-waves|vip-set|mark-kinds|nearby-rules|own-games|wind.*)\.mjs$/;
const SQL = /\b(SELECT|INSERT|UPDATE|DELETE|WHERE|FROM|JOIN|VALUES|CREATE|CASE|l\.reason|ORDER BY|IS NULL|IS NOT)\b/;
/** Fields whose words a phone shows. */
const FIELD = /^(error|title|body|label|name|description|subtitle|text|note|why|origin|what|reason|detail|message|unit)$/;

function collect() {
  const seen = new Map();
  for (const name of fs.readdirSync(API).filter((f) => f.endsWith('.mjs') && !STAFF.test(f))) {
    const ast = parse(fs.readFileSync(path.join(API, name), 'utf8'), { sourceType: 'module', plugins: ['topLevelAwait'] });
    traverse(ast, {
      'StringLiteral|TemplateLiteral'(p) {
        const up = p.parentPath;
        if (up.isImportDeclaration() || up.isExportDeclaration() || up.isTaggedTemplateExpression() || (up.isObjectProperty() && up.node.key === p.node) || (up.isMemberExpression() && up.node.property === p.node)) return;
        if (up.isBinaryExpression() && /^[!=]==?$/.test(up.node.operator)) return;
        if (p.findParent((x) => x.isCallExpression() && x.get('callee').isMemberExpression() && x.get('callee.object').isIdentifier({ name: 'console' }))) return;
        const { key } = trimmed(wordsOf(p.node).text);
        if (!key || SQL.test(key)) return;
        const refusal = !!p.findParent((x) => x.isNewExpression() && x.get('callee').isIdentifier() && /Error$/.test(x.node.callee.name));
        const prop = p.findParent((x) => x.isObjectProperty() || x.isFunction());
        const field = !!prop?.isObjectProperty() && !prop.node.computed && FIELD.test(prop.node.key.name ?? prop.node.key.value ?? '');
        // What a bonus notice gives ("25 jeton"): a notice's sentence carries it, in the phone's language.
        if (key !== '{0} jeton' && !TURKISH.test(key) && !((refusal || field) && /[a-z]{2,} [a-z]{2,}|^[A-Z][a-z]{2,}$/.test(key.replace(/\{\d+\}/g, '')))) return;
        // A pattern ([^a-zçğ…]), an alphabet, a single letter.
        if (/\\[dpsw]|\[\^?\w-\w|^.$|^\S*[çğıöşü]{3,}\S*$/u.test(key)) return;
        (seen.get(key) ?? seen.set(key, []).get(key)).push(`${name}:${p.node.loc.start.line}`);
      },
    });
  }
  return seen;
}

module.exports = { collect, API };

if (require.main === module) {
  const seen = collect();
  if (process.argv.includes('--json')) console.log(JSON.stringify([...seen].map(([k, at]) => ({ k, at }))));
  else {
    const en = JSON.parse(fs.readFileSync(path.join(API, 'i18n', 'en.json'), 'utf8'));
    const off = new Set(JSON.parse(fs.readFileSync(path.join(API, 'i18n', 'not-text.json'), 'utf8')));
    const missing = [...seen.keys()].filter((k) => !Object.hasOwn(en, k) && !off.has(k));
    const stale = Object.keys(en).filter((k) => !seen.has(k));
    console.log(`${seen.size} söz, ${missing.length} eksik, ${stale.length} fazla`);
    for (const k of missing) console.log(`+ ${JSON.stringify(k)}  ${seen.get(k)[0]}`);
    for (const k of stale) console.log(`- ${JSON.stringify(k)}`);
  }
}
